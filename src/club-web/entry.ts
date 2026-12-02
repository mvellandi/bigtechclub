import { defaultVariant } from './default';
import { applicationRoot } from '../ui/mount';
import '../../themes/pocket-atlas.css';
import '../../themes/components.css';
import '../../main.css';

async function start() {
  const variant = import.meta.env.DEV
    ? (await import('./variants.dev')).developmentVariant()
    : defaultVariant;
  applicationRoot().dataset.variant = variant.id;
  return variant.mount(import.meta.hot);
}

void start();

if (import.meta.hot) import.meta.hot.accept();
