const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const swipe = readFileSync(path.join(ROOT, 'src/hooks/use-edge-swipe-back.ts'), 'utf8');
const feedback = readFileSync(
  path.join(ROOT, 'src/components/mobile/feedback-sheet.tsx'),
  'utf8'
);
const settingsPage = readFileSync(
  path.join(ROOT, 'src/components/mobile/settings-page.tsx'),
  'utf8'
);

test('边缘右滑返回用非被动 touchmove 阻止原生滚动/选择手势抢走拖动', () => {
  assert.match(
    swipe,
    /addEventListener\(\s*"touchmove",\s*onTouchMove,\s*\{\s*passive:\s*false\s*\}\s*\)/,
    '必须用 passive:false 的 touchmove 监听才能 preventDefault'
  );
  assert.match(swipe, /event\.preventDefault\(\)/, '横向拖动期间要拦掉默认滚动');
  assert.match(
    swipe,
    /removeEventListener\("touchmove", onTouchMove\)/,
    '监听必须在卸载/换节点时清理'
  );
});

test('意见反馈页导航栏与其它二级页一致：左侧 ChevronLeft + 上一页标题，标题居中', () => {
  assert.match(feedback, /ChevronLeft/, '返回箭头必须用 ChevronLeft');
  assert.doesNotMatch(feedback, /ArrowLeft/, '不允许继续使用旧 ArrowLeft 图标');
  assert.match(
    feedback,
    /className="relative flex min-h-11 shrink-0 items-center justify-center border-b-\[0\.5px\] border-border\/60 px-14"/,
    '导航栏容器样式需与 MobileSettingsPage 对齐'
  );
  assert.match(feedback, /t\("mobile\.tab\.me"\)/, '返回按钮文案用上一页标题「我的」');
  assert.match(settingsPage, /ChevronLeft/, '对照：二级页容器使用 ChevronLeft');
});
