import './ui/style.css';
import { App } from './app';

const host = document.getElementById('app');
if (!host) throw new Error('Missing #app element');
try {
  new App(host);
} catch (error) {
  console.error(error);
  host.textContent =
    'HoloCAD could not start 3D graphics. Update your browser, or turn on "hardware acceleration" in its settings.';
}
