import { captureHost } from './walkSession';
if (!import.meta.env.DEV) throw new Error('Walk export requires the development server');
const viewport = document.querySelector<HTMLElement>('#viewport')!;
const query = new URLSearchParams(location.search);
if (query.has('capture')) void captureHost(viewport, query);
else void import('./walkStudio').then(({ studio }) => studio(viewport));
