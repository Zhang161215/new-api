/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import zhCNTranslation from './locales/zh-CN.json';
import { supportedLanguages } from './language';

// 每个语言包压缩后约 60~110KB，简体中文（兜底语言）随主包，其余用到才下载。
const localeLoaders = {
  en: () => import('./locales/en.json'),
  'zh-TW': () => import('./locales/zh-TW.json'),
  fr: () => import('./locales/fr.json'),
  ru: () => import('./locales/ru.json'),
  ja: () => import('./locales/ja.json'),
  vi: () => import('./locales/vi.json'),
};

const lazyLocales = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    const load = localeLoaders[language];
    if (!load) {
      callback(new Error(`no locale: ${language}`), false);
      return;
    }
    load()
      .catch(() => load())
      .then((module) => (module.default || module)[namespace])
      .then(
        (data) => callback(null, data),
        (error) => callback(error, false),
      );
  },
};

// 首次渲染前等它完成，避免先闪一下中文；下载失败会退回简体中文。
export const i18nReady = i18n
  .use(lazyLocales)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    load: 'currentOnly',
    supportedLngs: supportedLanguages,
    resources: {
      'zh-CN': zhCNTranslation,
    },
    partialBundledLanguages: true,
    fallbackLng: 'zh-CN',
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  })
  .catch(() => {});

window.__i18n = i18n;

export default i18n;
