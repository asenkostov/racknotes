import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/ibm-plex-sans/cyrillic-400.css';
import '@fontsource/ibm-plex-sans/cyrillic-600.css';
import '@fontsource/ibm-plex-sans/cyrillic-700.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { DEMO } from './lib/demo.ts';
import { toast } from './lib/ui.svelte.ts';

if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

// The screens are live queries: they fill in as soon as the demo data is there.
if (DEMO) import('./lib/demo-seed.ts').then(m => m.seedDemo()).catch(() => toast('Демото не можа да се зареди.'));

export default mount(App, { target: document.getElementById('app')! });
