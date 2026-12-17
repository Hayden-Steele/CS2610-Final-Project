import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { HelpProvider } from './components/Help';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <HelpProvider>
          <App />
        </HelpProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
