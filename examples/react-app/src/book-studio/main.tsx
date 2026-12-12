import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'fountainjs-editor/styles.css';
import './studio.css';
import { Studio } from './Studio';
createRoot(document.getElementById('root')!).render(<StrictMode><Studio /></StrictMode>);
