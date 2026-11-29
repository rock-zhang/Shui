const { test } = require('node:test');
const assert = require('node:assert/strict');

const locales = require('./load-typescript.cjs')('src/lib/i18n/locales.ts');
const dictionaries = require('./load-typescript.cjs')('src/lib/i18n/messages.ts');
const i18next = require('i18next');
const instance = require('./load-typescript.cjs')('src/lib/i18n/instance.ts', {
  i18next: { default: i18next },
}).default;

const SUPPORTED = locales.SUPPORTED_LOCALES;
const dictionaryOf = (locale) => dictionaries.resources[locale].translation;
const placeholders = (value) =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test('system preference follows the system locale', () => {
  assert.equal(locales.resolveLocale('system', 'zh-CN'), 'zh-CN');
  assert.equal(locales.resolveLocale('system', 'en-US'), 'en-US');
  assert.equal(locales.resolveLocale('zh-CN', 'en-US'), 'zh-CN');
  assert.equal(locales.resolveLocale('en-US', 'zh-CN'), 'en-US');
});

test('language tags are normalized for every supported region', () => {
  assert.equal(locales.localeFromLanguageTag('zh'), 'zh-CN');
  assert.equal(locales.localeFromLanguageTag('zh-CN'), 'zh-CN');
  assert.equal(locales.localeFromLanguageTag('zh-Hans'), 'zh-CN');
  assert.equal(locales.localeFromLanguageTag('zh-TW'), 'zh-TW');
  assert.equal(locales.localeFromLanguageTag('zh-Hant'), 'zh-TW');
  assert.equal(locales.localeFromLanguageTag('zh-HK'), 'zh-TW');
  assert.equal(locales.localeFromLanguageTag('en'), 'en-US');
  assert.equal(locales.localeFromLanguageTag('en-GB'), 'en-US');
  assert.equal(locales.localeFromLanguageTag('ja-JP'), 'ja-JP');
  assert.equal(locales.localeFromLanguageTag('de-AT'), 'de-DE');
  assert.equal(locales.localeFromLanguageTag(''), 'en-US');
  assert.equal(locales.localeFromLanguageTag(null), 'en-US');
});

test('only supported preferences and locales pass validation', () => {
  assert.equal(locales.isLanguagePreference('system'), true);
  assert.equal(locales.isLanguagePreference('zh-CN'), true);
  assert.equal(locales.isLanguagePreference('ja-JP'), true);
  assert.equal(locales.isLanguagePreference('it-IT'), false);
  assert.equal(locales.isLanguagePreference(null), false);
  assert.equal(locales.isLocale('zh-CN'), true);
  assert.equal(locales.isLocale('system'), false);
  assert.equal(locales.isLocale('zh'), false);
});

test('named placeholders interpolate through the runtime instance', async () => {
  for (let tick = 0; tick < 100 && !instance.isInitialized; tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(instance.t('streak.badge', { days: 3, lng: 'zh-CN' }), '3 天');
  assert.equal(instance.t('streak.badge', { days: 3, lng: 'en-US' }), '3 days');
  // 缺 key 时原样返回 key，便于一眼看出漏翻。
  assert.equal(instance.t('not.a.real.key', { lng: 'zh-CN' }), 'not.a.real.key');
});

test('every supported locale ships the same key set as chinese', () => {
  assert.deepEqual(
    Object.keys(dictionaries.resources).sort(),
    [...SUPPORTED].sort()
  );
  const reference = Object.keys(dictionaryOf('zh-CN')).sort();
  for (const locale of SUPPORTED) {
    assert.deepEqual(
      Object.keys(dictionaryOf(locale)).sort(),
      reference,
      `${locale} 词典键与中文不一致`
    );
  }
});

test('no dictionary entry is empty', () => {
  for (const locale of SUPPORTED) {
    for (const [key, value] of Object.entries(dictionaryOf(locale))) {
      assert.equal(
        value.trim().length > 0,
        true,
        `${locale} has an empty message for ${key}`
      );
    }
  }
});

test('english copy does not keep chinese-only sentences', () => {
  const chineseOnly = Object.entries(dictionaryOf('en-US')).filter(
    ([, value]) => /[\u4e00-\u9fa5]/.test(value)
  );
  assert.deepEqual(chineseOnly.map(([key]) => key), []);
});

test('placeholders match the chinese source for every locale', () => {
  const source = dictionaryOf('zh-CN');
  for (const locale of SUPPORTED) {
    const dictionary = dictionaryOf(locale);
    for (const key of Object.keys(source)) {
      const expected = placeholders(source[key]);
      const actual = placeholders(dictionary[key]);
      assert.deepEqual(
        actual,
        expected,
        `${locale} ${key}: placeholders differ (zh=${expected.join(',')}, ${locale}=${actual.join(',')})`
      );
    }
  }
});

test('weekday key maps cover all seven days in every dictionary', () => {
  assert.equal(dictionaries.WEEKDAY_SHORT_KEYS.length, 7);
  assert.equal(dictionaries.WEEKDAY_LONG_KEYS.length, 7);
  for (let day = 0; day < 7; day += 1) {
    assert.equal(
      dictionaries.WEEKDAY_SHORT_KEYS[day],
      `weekday.short.${day}`
    );
    assert.equal(dictionaries.WEEKDAY_LONG_KEYS[day], `weekday.long.${day}`);
    for (const locale of SUPPORTED) {
      const dictionary = dictionaryOf(locale);
      assert.ok(
        dictionary[dictionaries.WEEKDAY_SHORT_KEYS[day]],
        `${locale} 缺少 ${dictionaries.WEEKDAY_SHORT_KEYS[day]}`
      );
      assert.ok(
        dictionary[dictionaries.WEEKDAY_LONG_KEYS[day]],
        `${locale} 缺少 ${dictionaries.WEEKDAY_LONG_KEYS[day]}`
      );
    }
  }
});

test('native dictionaries stay aligned with the chinese reference', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', 'src-tauri', 'locales');
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const dicts = Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => [file.replace(/\.json$/, ''), read(file)])
  );
  // 原生侧语言清单必须与前端 SUPPORTED 完全一致：少一种会在系统语言下退回英文，
  // 多一种则是没人维护的孤儿文件。
  assert.deepEqual(Object.keys(dicts).sort(), [...SUPPORTED].sort());
  const reference = dicts['zh-CN'];
  const referenceKeys = Object.keys(reference).sort();
  for (const locale of SUPPORTED) {
    const dictionary = dicts[locale];
    assert.ok(dictionary, `${locale} 缺少原生词典`);
    assert.deepEqual(
      Object.keys(dictionary).sort(),
      referenceKeys,
      `${locale} 原生词典键与中文不一致`
    );
    for (const key of referenceKeys) {
      assert.equal(
        String(dictionary[key] ?? '').trim().length > 0,
        true,
        `${locale} 的 ${key} 为空`
      );
      // 占位符写错不会报错，只会在界面上原样留下 {time} 之类的花括号。
      assert.deepEqual(
        placeholders(dictionary[key]),
        placeholders(reference[key]),
        `${locale} ${key} 的占位符与中文不一致`
      );
    }
  }
});
