import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createJointFocus } from '../src/viewer/joint-focus.ts';
import { withJointRole } from '../src/model/joint-view-types.ts';

function fixture() {
  const geometry = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial({ color: 0xf0a020 });
  const bolt = new THREE.MeshStandardMaterial({ color: 0xb4b4b4, metalness: 0.5 });
  const postTieMaterial = new THREE.MeshStandardMaterial({ color: 0x168eae });
  const purlinTieMaterial = new THREE.MeshStandardMaterial({ color: 0xa34fba });
  const moduleMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, map: new THREE.Texture() });
  const groups = { model: new THREE.Group(), modules: new THREE.Group(), postTies: new THREE.Group(), purlinTies: new THREE.Group() };
  groups.postTieHardware = new THREE.Group();
  groups.purlinTieHardware = new THREE.Group();
  groups.model.add(groups.modules, groups.postTies, groups.purlinTies);
  groups.postTies.add(groups.postTieHardware);
  groups.purlinTies.add(groups.purlinTieHardware);
  const add = (group, material, instanced = false) => {
    const mesh = instanced ? new THREE.InstancedMesh(geometry, material, 2) : new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const column = withJointRole(add(groups.model, steel), 'post');
  const frameBolt = withJointRole(add(groups.model, bolt, true), 'foot');
  const postTie = add(groups.postTies, postTieMaterial), postBolt = add(groups.postTieHardware, bolt, true);
  withJointRole(postBolt, 'foot'); // 立柱拉杆的抱箍螺栓复用斜撑节点的规格
  const purlinTie = add(groups.purlinTies, purlinTieMaterial), purlinBolt = add(groups.purlinTieHardware, bolt, true);
  const moduleMats = [steel, moduleMaterial, steel];
  const module = add(groups.modules, moduleMats);
  module.castShadow = false;
  const resources = [];
  const focus = createJointFocus(groups, { track: resource => (resources.push(resource), resource) });
  return { groups, steel, bolt, postTieMaterial, purlinTieMaterial, moduleMaterial, moduleMats,
    column, frameBolt, postTie, postBolt, purlinTie, purlinBolt, module, resources, focus,
    dispose() {
      geometry.dispose();
      moduleMaterial.map.dispose();
      for (const material of [steel, bolt, postTieMaterial, purlinTieMaterial, moduleMaterial, ...resources]) material.dispose();
    } };
}

test('拉杆及其紧固件保持原材质，共享螺栓材质的非拉杆构件单独淡化', () => {
  const f = fixture();
  try {
    f.focus.apply('postTie');
    assert.equal(f.postTie.material, f.postTieMaterial);
    assert.equal(f.postBolt.material, f.bolt);
    assert.notEqual(f.frameBolt.material, f.bolt);
    assert.equal(f.frameBolt.material.opacity, 0.22);
    assert.equal(f.frameBolt.material.depthWrite, false);
    assert.equal(f.frameBolt.castShadow, false);
    assert.equal(f.column.material, f.steel);
    assert.equal(f.column.receiveShadow, true);
    assert.equal(f.postBolt.castShadow, true);
    assert.equal(f.bolt.opacity, 1);
    assert.equal(f.bolt.transparent, false);
    assert.equal(f.steel.color.getHex(), 0xf0a020);
    assert.equal(f.module.material[1].map, null);
    assert.notEqual(f.moduleMaterial.map, null);
    f.focus.apply('purlinTie');
    assert.equal(f.column.receiveShadow, false);
    assert.equal(f.purlinBolt.material, f.bolt);
    assert.equal(f.purlinTie.material, f.purlinTieMaterial);
    assert.notEqual(f.postBolt.material, f.bolt);
  } finally { f.dispose(); }
});

test('退出节点准确恢复单/多材质引用及阴影状态，重复切换复用克隆', () => {
  const f = fixture();
  try {
    f.groups.purlinTies.visible = false;
    f.focus.apply('postTie');
    f.focus.apply('purlinTie');
    const count = f.resources.length, contextBolt = f.frameBolt.material;
    for (let i = 0; i < 4; i++) {
      f.focus.apply('postTie');
      f.focus.apply('purlinTie');
      f.focus.apply(null);
    }
    assert.equal(f.resources.length, count);
    assert.equal(f.column.material, f.steel);
    assert.equal(f.frameBolt.material, f.bolt);
    assert.equal(f.module.material, f.moduleMats);
    assert.equal(f.module.castShadow, false);
    assert.equal(f.module.receiveShadow, true);
    assert.equal(f.column.castShadow, true);
    assert.equal(f.groups.purlinTies.visible, false);
    f.focus.apply('postTie');
    assert.equal(f.frameBolt.material, contextBolt);
    f.focus.restore();
    assert.equal(f.frameBolt.material, f.bolt);
  } finally { f.dispose(); }
});

test('封口按构件归属分离共享材质，配色和透明状态同步且不反向污染原材质', () => {
  const f = fixture();
  try {
    const postCap = f.focus.materialFor(f.bolt, f.postBolt);
    const contextCap = f.focus.materialFor(f.bolt, f.frameBolt);
    const tieCap = f.focus.materialFor(f.postTieMaterial, f.postTie);
    assert.notEqual(postCap, contextCap);
    assert.equal(f.focus.materialFor(f.bolt, f.postBolt), postCap);
    f.focus.apply('postTie');
    assert.equal(postCap.opacity, 1);
    assert.equal(contextCap.opacity, 0.22);
    assert.equal(postCap.side, THREE.DoubleSide);
    assert.equal(contextCap.side, THREE.DoubleSide);
    assert.equal(f.bolt.side, THREE.FrontSide);
    const contextColor = f.frameBolt.material.color.clone();
    f.focus.restore();
    f.postTieMaterial.color.setHex(0xb8bfc5);
    f.steel.color.setHex(0xb8bfc5);
    f.focus.apply('postTie');
    assert.equal(tieCap.color.getHex(), 0xb8bfc5);
    assert.equal(f.column.material.color.getHex(), 0xb8bfc5);
    assert.equal(f.frameBolt.material.color.getHex(), contextColor.getHex());
    const version = contextCap.version;
    f.focus.apply('postTie');
    assert.equal(contextCap.version, version, '同状态更新不重复标记着色器重编译');
    f.bolt.opacity = 0.42;
    f.bolt.transparent = true;
    f.bolt.depthWrite = false;
    f.focus.apply(null);
    assert.equal(contextCap.opacity, 0.42);
    assert.equal(contextCap.transparent, true);
    assert.equal(contextCap.depthWrite, false);
  } finally { f.dispose(); }
});

test('各节点仅突出参与连接的构件及对应五金，周边构件和切面使用同一淡灰材质效果', t => {
  const groups = { model: new THREE.Group() };
  const geometry = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial({ color: 0xf0a020 });
  const tracked = [geometry, steel];
  t.after(() => tracked.forEach(r => r.dispose()));
  const joints = {
    pedestal: ['post'], screw: ['post'], foot: ['post', 'brace', 'pile'],
    top: ['post', 'beam'], btop: ['brace', 'beam'], clip: ['purlin', 'beam'],
    mod: ['purlin', 'module'], side: ['purlin', 'module', 'mod'], splice: ['purlin', 'purlinConnector'],
    postTie: ['post', 'pile'], beamTie: ['beam'], braceTie: ['brace'], purlinTie: ['purlin'],
  };
  const roles = new Set([...Object.keys(joints), ...Object.values(joints).flat()]);
  const meshes = new Map();
  for (const role of roles) {
    if (role === 'side') continue; // 边压块与中压块的五金均归入 mod
    const mesh = withJointRole(new THREE.Mesh(geometry, steel), role);
    groups.model.add(mesh);
    meshes.set(role, mesh);
  }
  const focus = createJointFocus(groups, { track: m => (tracked.push(m), m) });
  for (const [type, members] of Object.entries(joints)) {
    focus.apply(type);
    for (const [role, mesh] of meshes) {
      const primary = role === type || members.includes(role);
      const cover = primary && ['module', 'purlinConnector'].includes(role);
      assert.equal(mesh.material === steel, primary && !cover, type + '/' + role);
      const cap = focus.materialFor(mesh.material, mesh);
      for (const material of [mesh.material, cap]) {
        assert.equal(material.visible, true);
        assert.equal(material.color.getHex(), primary ? 0xf0a020 : 0xc4cbd3);
        assert.equal(material.opacity, cover ? 0.45 : primary ? 1 : 0.22);
        assert.equal(material.transparent, !primary || cover);
        assert.equal(material.depthWrite, primary && !cover);
      }
    }
  }
});
