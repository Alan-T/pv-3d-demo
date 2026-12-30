import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { enabledTieSpans } from '../src/domain/tie-spans.ts';
import { postTieHeights, calculatePostTies, postTieLengths } from '../src/domain/post-tie-layout.ts';
import { PRESETS, TIE_SECTION_LIB } from '../src/config.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { resolveMemberSections } from '../src/domain/specs/section-spec.ts';
import { solve, layoutEW } from '../src/domain/solve.ts';
import { PostTiePart } from '../src/model/parts/post-tie.ts';
import { createSectionShape } from '../src/model/geometry/section-geometry.ts';

test('双立柱默认只启用立柱拉杆，关闭后跨位保留，重新勾选恢复原布置', () => {
  const preset = structuredClone(PRESETS.A);
  delete preset.braceTieEnabled;
  delete preset.postTieEnabled;
  delete preset.beamTieEnabled;
  const drawing = new DrawingLayouts(preset);
  const sections = resolveMemberSections(drawing.active.members);
  function installed() {
    const p = drawing.getModelParameters();
    return calculatePostTies(p, solve(p, sections), layoutEW(p, sections)).map(row => row.rods.map(rod => rod.bay));
  }
  const defaults = drawing.getModelParameters();
  assert.deepEqual([defaults.braceTieEnabled, defaults.postTieEnabled, defaults.beamTieEnabled], [false, true, false]);
  drawing.captureParameters({ postTieF: 'custom', postTieSpansF: [0, 1], postTieR: 'all' });
  const before = installed();
  assert.deepEqual(before[0], [1, 1]);
  assert.ok(before[1].length > 0);
  drawing.captureParameters({ postTieEnabled: 0, braceTieEnabled: 1, beamTieEnabled: 1 });
  assert.deepEqual(installed(), [[], []]);
  drawing.select('2');
  assert.deepEqual(installed(), [[], []]);
  assert.equal(drawing.getModelParameters().purlinTies, 'all');
  drawing.captureParameters({ postTieEnabled: 1 });
  drawing.select('1');
  assert.deepEqual(installed(), before);
  assert.equal(drawing.getModelParameters().braceTieEnabled, 1);
  assert.equal(drawing.getModelParameters().beamTieEnabled, 1);
  drawing.reset();
  assert.deepEqual(drawing.getModelParameters(), defaults);
});

test('二维孔位规则：整百孔距、柱顶余量优先接近225，低柱退化为水平杆', () => {
  assert.deepEqual(postTieHeights({postLength:2298,embed:1500,strutHeight:250}), {topOffset:248,holeRise:100});
  assert.deepEqual(postTieHeights({postLength:3390,embed:1500,strutHeight:250}), {topOffset:240,holeRise:1200});
  assert.deepEqual(postTieHeights({postLength:2100,embed:1500,strutHeight:250}), {topOffset:150,holeRise:0});
});

test('南北坡向和顺坡选项决定后柱底标高与后排立柱拉杆孔距', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const sections = resolveMemberSections(PRESETS.A.layouts[0].members);
  // 柱距 3000、埋深 1500。双坡留出 300 mm 高差，计算后排拉杆时扣除该余量。
  for (const [slopeNS, alongSlope, rearBottom, holeRise] of [
    [-10, 0, -1800, 1200], [0, 0, -1500, 1200], [10, 0, -1800, 1200],
    [-10, 1, -1800, 1500], [0, 1, -1500, 1200], [10, 1, -1500, 1200],
  ]) {
    const p = { ...parameters, slopeNS, alongSlope };
    const s = solve(p, sections);
    assert.equal(s.gR, slopeNS * 30);
    assert.equal(s.botF, -1500);
    assert.equal(s.botR, rearBottom);
    assert.equal(s.lenR, s.topR - rearBottom);
    const [front, rear] = calculatePostTies(p, s, layoutEW(p, sections));
    assert.equal(front.holeRise, 100);
    assert.equal(rear.topOffset, 240);
    assert.equal(rear.holeRise, holeRise);
    assert.equal(rear.bottom, s.topR - 240 - holeRise);
  }
});

test('安装状态：无、首末跨、全部、自定义；单跨不重复', () => {
  assert.deepEqual(enabledTieSpans('ends', [], 1), [true]);
  assert.deepEqual(enabledTieSpans('none', [], 3), [false,false,false]);
  assert.deepEqual(enabledTieSpans('all', [], 3), [true,true,true]);
  assert.deepEqual(enabledTieSpans('custom', [0,1,0,1], 3), [false,true,false]);
});

test('±100mm含边界，整对选用平地长度；超出时使用两根实际长度', () => {
  assert.deepEqual(postTieLengths(2500,1200,.05).lengths,[3040,3040]);
  for (const slope of [.09,-.09]) {
    const result=postTieLengths(2500,1200,slope);
    assert.deepEqual(result.actualLengths.slice().sort(),[2940,3140]);
    assert.deepEqual(result.lengths,[3040,3040]);
  }
  assert.deepEqual(postTieLengths(2500,1200,.1).lengths,[3150,2930]);
  assert.deepEqual(postTieLengths(2500,1200,.096).lengths,[3150,2940]); // 仅一根超出也不能共用平地长度
  assert.deepEqual(postTieLengths(2500,1200,-.1).lengths,[2930,3150]);
});

test('两方案及正负东西坡度：选用下料长度、真实安装孔、实体长度一致', () => {
  for (const preset of ['A','B']) for (const slopeEW of [-10,0,10]) for (const slopeNS of [-5,0,5]) {
    const sections = resolveMemberSections(PRESETS[preset].layouts[0].members);
    const p = { ...getPresetParameters(PRESETS[preset]), slopeEW, slopeNS };
    const s = solve(p, sections), layout = layoutEW(p, sections);
    const rows=calculatePostTies(p,s,layout);
    for (const row of rows) {
      assert.equal(row.rods.length,4);
      const parent=new THREE.Group(), resources=[];
      const post = row.rear ? sections.postR : sections.postF;
      const material = new THREE.MeshBasicMaterial();
      const part=new PostTiePart({section:sections.postTie,
        material, track:g=>(resources.push(g),g)});
      const boltCalls=[];
      part.build({row,parent,bolts:{add:(kind,point,axis,up,thickness)=>
        boltCalls.push({kind,point,axis:axis.clone(),up:up.clone(),thickness})}});
      assert.equal(boltCalls.length,row.rods.length*2);
      row.rods.forEach((rod,index)=>{
        const span=layout.zs[rod.bay+1]-layout.zs[rod.bay];
        const actual=Math.round(Math.hypot(span*layout.ew.ca,rod.direction*row.holeRise+span*slopeEW/100)/10)*10+270;
        assert.equal(rod.actualLength,actual);
        const flat=Math.round(Math.hypot(span,row.holeRise)/10)*10+270;
        const pair=row.rods.filter(other=>other.bay===rod.bay);
        assert.equal(rod.length,pair.every(other=>Math.abs(other.actualLength-flat)<=100)?flat:actual);
        assert.equal(rod.start.z,layout.zs[rod.bay]*layout.ew.ca);
        const mesh=parent.children[index];
        assert.ok(mesh.matrix.determinant()>0);
        const a=new THREE.Vector3(0,0,0).applyMatrix4(mesh.matrix);
        const b=new THREE.Vector3(0,0,1).applyMatrix4(mesh.matrix);
        assert.ok(Math.abs(a.distanceTo(b)*1000-rod.length)<1e-6);
        const hole=new THREE.Vector3(row.x+rod.direction*post.d/2,rod.start.y,rod.start.z).multiplyScalar(.001);
        assert.ok(new THREE.Line3(a,b).closestPointToPoint(hole,true,new THREE.Vector3()).distanceTo(hole)<1e-8);
        for (const [endIndex,point] of [rod.start,rod.end].entries()) {
          const bolt=boltCalls[index*2+endIndex];
          assert.equal(bolt.kind,'postTie');
          assert.equal(bolt.thickness,post.t+sections.postTie.t);
          assert.ok(Math.abs(bolt.point.x-(row.x+rod.direction*(post.d/2-post.t))*.001)<1e-8);
          assert.equal(bolt.point.y,point.y*.001);
          assert.equal(bolt.point.z,point.z*.001);
          assert.equal(bolt.axis.x,-rod.direction);
          assert.ok(Math.abs(bolt.axis.dot(bolt.up))<1e-8);
        }
      });
      resources.forEach(g=>g.dispose()); material.dispose();
    }
  }
});

test('两类拉杆 C/L 往返切换及预设恢复：截面形状正确，各排布独立', () => {
  const libraryBefore = structuredClone(TIE_SECTION_LIB);
  const areas = { 'L35*35*1.6': 109.44, 'C59*39*8*1.6': 234.56, 'C60*40*10*1.6': 245.76 };
  for (const preset of Object.values(PRESETS)) {
    const drawing = new DrawingLayouts(preset);
    for (const [index, layout] of drawing.layouts.entries()) {
      drawing.select(layout.id);
      for (const key of ['postTie', 'purlinTie']) {
        const original = resolveMemberSections(drawing.active.members)[key];
        if (key === 'postTie' && preset.pileFoundationType === 'd') {
          drawing.setSection(key, 'L35*35*1.6');
          assert.equal(original.type, 'roundBar');
          assert.deepEqual(resolveMemberSections(drawing.active.members)[key], original);
          continue;
        }
        for (const name of ['L35*35*1.6', 'C59*39*8*1.6', 'L35*35*1.6', 'C60*40*10*1.6']) {
          drawing.setSection(key, name);
          const section = resolveMemberSections(drawing.active.members)[key];
          const area = Math.abs(THREE.ShapeUtils.area(createSectionShape(section).getPoints())) * 1e6;
          assert.equal(section.name, name);
          assert.ok(Math.abs(area - areas[name]) < 1e-6, name);
          if (section.type === 'L') assert.ok(!Object.hasOwn(section, 'l'));
          assert.equal(original.name, preset.layouts[index].members[key].section);
        }
        drawing.reset();
        drawing.select(layout.id);
        assert.deepEqual(resolveMemberSections(drawing.active.members)[key], original);
      }
    }
  }
  assert.deepEqual(TIE_SECTION_LIB, libraryBefore);
});

test('各立柱拉杆截面安装肢居中，正负坡度下螺栓轴线穿过真实通孔', () => {
  for (const name of TIE_SECTION_LIB) for (const slopeEW of [-10, 0, 10]) {
    const members = structuredClone(PRESETS.A.layouts[0].members);
    members.postTie.section = name;
    const sections = resolveMemberSections(members);
    const section = sections.postTie;
    const parameters = { ...getPresetParameters(PRESETS.A), slopeEW };
    const solution = solve(parameters, sections), layout = layoutEW(parameters, sections);
    for (const row of calculatePostTies(parameters, solution, layout)) {
      const parent = new THREE.Group();
      const postSection = row.rear ? sections.postR : sections.postF;
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      const part = new PostTiePart({ section, material, track: geometry => geometry });
      try {
        const bolts = [];
        part.build({ row, parent, bolts: { add: (kind, point, axis, up, thickness) => bolts.push({ point, thickness }) } });
        const { geometry } = parent.children[0];
        geometry.computeBoundingBox();
        const box = geometry.boundingBox;
        assert.ok(Math.abs(box.min.x + section.d / 2 * .001) < 1e-7);
        assert.ok(Math.abs(box.max.x - section.d / 2 * .001) < 1e-7);
        parent.updateMatrixWorld(true);
        row.rods.forEach((rod, index) => {
          const mesh = parent.children[index];
          const outward = new THREE.Vector3(rod.direction, 0, 0);
          for (const bolt of bolts.slice(index * 2, index * 2 + 2)) {
            assert.equal(bolt.thickness, postSection.t + section.t);
            const surface = bolt.point.clone().addScaledVector(outward, postSection.t * .001);
            const ray = new THREE.Raycaster(surface.addScaledVector(outward, -.01), outward);
            assert.equal(ray.intersectObject(mesh, false).length, 0, '螺栓轴线处贯通');
            const across = new THREE.Vector3().setFromMatrixColumn(mesh.matrix, 0);
            ray.ray.origin.addScaledVector(across, .0068);
            assert.equal(ray.intersectObject(mesh, false).length, 0, '孔边内侧贯通');
            ray.ray.origin.addScaledVector(across, .0004);
            const hits = ray.intersectObject(mesh, false);
            assert.ok(hits.length >= 2, `${section.name}: Ø14 孔外保留安装肢`);
            assert.ok(Math.abs(hits[0].distance - .01) < 1e-7);
            assert.ok(Math.abs(hits.at(-1).distance - (.01 + section.t * .001)) < 1e-7);
          }
        });
      } finally {
        new Set(parent.children.map(mesh => mesh.geometry)).forEach(g => g.dispose());
        material.dispose();
      }
    }
  }
});
