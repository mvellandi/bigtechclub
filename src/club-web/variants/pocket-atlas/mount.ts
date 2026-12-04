import { mountClub } from '../../mount';
import { copy } from './copy';
import './pocket-atlas.css';
import './edits.css';

export const mountPocketAtlas = (hot?: ImportMeta['hot']) => mountClub('pocket-atlas', copy, hot);
