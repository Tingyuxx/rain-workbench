import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './styles-editor.css';
import './styles-pickers.css';
import './styles-links.css';
import './styles-features.css';
import './styles-history.css';
import './styles-views.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('找不到 #root 容器');
}

createRoot(root).render(<App />);
