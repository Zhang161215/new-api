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

import React from 'react';
import * as LobeIcons from '@lobehub/icons';
import { LetterIcon, resolveLobeIcon } from './lobeIcons';

// 完整图标库，单独分包，只由 lobeIcons.jsx 动态引入。
export default function AllLobeIcon({ name, segments, parseProps }) {
  const { Icon, next } = resolveLobeIcon(LobeIcons, segments);
  if (!Icon) return <LetterIcon name={name} />;
  return <Icon {...parseProps(next)} />;
}
