import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

// "/" → web pública para clientes · "/admin" → panel (dueños y administrador)
const isAdmin = /^\/admin(\/|$)/.test(window.location.pathname);
const Page = lazy(() => (isAdmin ? import('./App.jsx') : import('./site/Landing.jsx')));
document.title = isAdmin ? 'Centinela · Panel' : 'Centinela · Avisos de hurto para tu tienda';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><Suspense fallback={null}><Page /></Suspense></React.StrictMode>,
);
