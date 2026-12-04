import { mountClub } from '../../mount';
import { copy } from './copy';
import './field-quest.css';
import './edits.css';

export const mountFieldQuest = (hot?: ImportMeta['hot']) => mountClub('field-quest', copy, hot);
