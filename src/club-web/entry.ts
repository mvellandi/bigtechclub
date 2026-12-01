import { defaultVariant } from './default';
import '../../themes/pocket-atlas.css';
import '../../themes/components.css';
import '../../main.css';

async function start() {
  if (import.meta.env.DEV) {
    const { developmentVariant } = await import('./variants.dev');
    return developmentVariant().mount(import.meta.hot);
  }
  return defaultVariant.mount();
}

void start();

if (import.meta.hot) import.meta.hot.accept();
