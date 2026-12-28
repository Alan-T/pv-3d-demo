import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createParameterEditor } from '../src/app/designer-parameters.ts';
import { createLayoutController } from '../src/app/layout-controller.ts';
import { PRESETS } from '../src/config/presets.ts';
import { DrawingLayouts } from '../src/domain/layout-variants.ts';
import { getPresetParameters } from '../src/domain/model-parameters.ts';
import { findParameterField } from '../src/domain/parameter-fields.ts';
import { updateNumericParameter } from '../src/domain/parameter-rules.ts';

test('屋面形式使用数值编码，旧图纸按单坡加载，首次启用人字顶按 200 mm 屋脊间隙反算柱距', () => {
  assert.deepEqual(findParameterField('roofType').options, [[0, '单坡'], [1, '人字顶']]);
  const spacing = findParameterField('innerPostSpacing');
  const legacy = structuredClone(PRESETS.A);
  delete legacy.roofType;
  delete legacy.innerPostSpacing;
  assert.deepEqual(getPresetParameters(legacy), getPresetParameters(PRESETS.A));
  for (const [preset, expected] of [[PRESETS.A, 1647], [PRESETS.B, 3458], [PRESETS.C, 4908]]) {
    const drawing = new DrawingLayouts(preset);
    assert.equal(drawing.sharedParameters.roofType, 0);
    assert.equal(spacing.when(drawing.getModelParameters()), false);
    drawing.captureParameters({ roofType: 1 });
    assert.equal(spacing.when(drawing.getModelParameters()), true);
    assert.equal(drawing.sharedParameters.innerPostSpacing, expected);
    assert.equal(getPresetParameters({ ...preset, roofType: 1 }).innerPostSpacing, expected);
    assert.equal(drawing.getRoofSpacingError(), '');
  }
});

test('间距取各排布的最大建议值，修改后按全部排布校核，提示不覆盖已填间距', () => {
  const preset = structuredClone(PRESETS.A);
  preset.layouts[1].members.purlin.section = 'C50*30*10*1.6';
  const drawing = new DrawingLayouts(preset);
  drawing.captureParameters({ roofType: 1 });
  assert.equal(drawing.sharedParameters.innerPostSpacing, 1681);
  drawing.captureParameters({ innerPostSpacing: 1460 });
  assert.match(drawing.getRoofSpacingError(), /^排布2.*1482 mm/);
  drawing.select('2');
  assert.equal(drawing.getModelParameters().innerPostSpacing, 1460);
  drawing.setSection('purlin', PRESETS.A.layouts[1].members.purlin.section);
  assert.equal(drawing.getRoofSpacingError(), '');
  drawing.captureParameters({ rows: 3 });
  assert.match(drawing.getRoofSpacingError(), /排布1、排布2/);
  assert.equal(drawing.sharedParameters.innerPostSpacing, 1460);
});

test('面板和标注按毫米编辑，切换屋面保留柱距与顺坡选择，各图纸独立重置', () => {
  const parameters = getPresetParameters(PRESETS.A);
  const context = { parameters, state: { preset: 'A' } };
  const layouts = createLayoutController(context, { closeEdit() {}, rebuild() {}, publish() {} });
  const { changeParameter } = createParameterEditor(context, { ...layouts, scheduleBuild: layouts.syncParameters });
  changeParameter('alongSlope', true);
  assert.equal(changeParameter('roofType', '1'), 1);
  assert.equal(parameters.innerPostSpacing, 1647);
  assert.equal(changeParameter('innerPostSpacing', '2016.7'), 2017);
  assert.equal(changeParameter('innerPostSpacing', '0'), 2017);
  assert.equal(updateNumericParameter(parameters, 'innerPostSpacing', 2018), true);
  assert.equal(changeParameter('roofType', '0'), 0);
  assert.equal(parameters.alongSlope, 1);
  changeParameter('roofType', '1');
  assert.equal(parameters.innerPostSpacing, 2018);
  layouts.applyPreset('C');
  assert.equal(parameters.roofType, 0);
  changeParameter('roofType', '1');
  layouts.applyPreset('A');
  assert.equal(parameters.innerPostSpacing, 2018);
  layouts.resetPreset();
  assert.deepEqual(parameters, getPresetParameters(PRESETS.A));
  layouts.applyPreset('C');
  assert.equal(parameters.innerPostSpacing, 4908);
});
