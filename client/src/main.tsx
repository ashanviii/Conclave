import { StrictMode, Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import Landing from './landing/Landing.tsx';
import { STATIC_SITE } from './landing/install.ts';
import { usePath } from './lib/router.tsx';
import './index.css';

// The app is loaded on demand so the landing page stays light. The hosted
// website (STATIC_SITE) has no server, so /app explains how to run it locally.
// If a new build replaced the chunk, reload once to pick up the current one.
const App = STATIC_SITE ? lazy(() => import('./landing/RunLocally.tsx')) : lazy(() =>
  import('./App.tsx').catch((err: unknown) => {
    const key = 'aa.chunk-reload';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      location.reload();
      return new Promise<never>(() => {});
    }
    throw err;
  }).then((m) => {
    sessionStorage.removeItem('aa.chunk-reload');
    return m;
  }),
);

function Root() {
  const path = usePath();
  const isApp = path === '/app' || path.startsWith('/app/');
  useEffect(() => {
    document.title = isApp ? 'Conclave' : 'Conclave · Every coding agent, side by side';
  }, [isApp]);
  return isApp ? (
    <Suspense fallback={<div className="bg-background h-dvh" />}>
      <App />
    </Suspense>
  ) : (
    <Landing />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
