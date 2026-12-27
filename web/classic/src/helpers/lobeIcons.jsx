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

import React, { lazy, Suspense } from 'react';
import { Avatar } from '@douyinfe/semi-ui';
import {
  Ai360,
  Azure,
  Claude,
  Cloudflare,
  Cohere,
  Coze,
  DeepSeek,
  Dify,
  Doubao,
  FastGPT,
  Gemini,
  Hunyuan,
  Jimeng,
  Jina,
  Kling,
  Minimax,
  Mistral,
  Moonshot,
  Ollama,
  OpenAI,
  OpenRouter,
  Perplexity,
  Qwen,
  Replicate,
  SiliconCloud,
  Spark,
  Suno,
  Venice,
  Wenxin,
  XAI,
  Xinference,
  Yi,
  Zhipu,
} from '@lobehub/icons';

// 常用图标随主包加载。完整图标库压缩后仍有 4.8MB，只在遇到这里没有的
// 图标名时才下载（见 lobeIconsAll.jsx）。
const BUNDLED = {
  Ai360,
  Azure,
  Claude,
  Cloudflare,
  Cohere,
  Coze,
  DeepSeek,
  Dify,
  Doubao,
  FastGPT,
  Gemini,
  Hunyuan,
  Jimeng,
  Jina,
  Kling,
  Minimax,
  Mistral,
  Moonshot,
  Ollama,
  OpenAI,
  OpenRouter,
  Perplexity,
  Qwen,
  Replicate,
  SiliconCloud,
  Spark,
  Suno,
  Venice,
  VeniceAI: Venice, // 线上模型配的是 VeniceAI
  Wenxin,
  XAI,
  Xinference,
  Yi,
  Zhipu,
};

export function LetterIcon({ name }) {
  return (
    <Avatar size='extra-extra-small'>
      {String(name).charAt(0).toUpperCase()}
    </Avatar>
  );
}

// 取 segments 对应的图标组件；next 是链式属性开始的位置。
export function resolveLobeIcon(icons, segments) {
  const base = icons[segments[0]];
  const variant = segments.length > 1 && base ? base[segments[1]] : undefined;
  const Icon = variant || base;
  const valid = typeof Icon === 'function' || typeof Icon === 'object';
  return { Icon: Icon && valid ? Icon : null, next: variant ? 2 : 1 };
}

export const bundledLobeIcons = BUNDLED;

const AllLobeIcon = lazy(() =>
  import('./lobeIconsAll').catch(() => ({ default: LetterIcon })),
);

export function RemoteLobeIcon(props) {
  return (
    <Suspense fallback={<LetterIcon name={props.name} />}>
      <AllLobeIcon {...props} />
    </Suspense>
  );
}
