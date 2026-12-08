import { useEffect } from 'react';
import KoriHelloWorldStudio from './components/KoriHelloWorldStudio';
import { OfflineIndicator } from './components/OfflineIndicator';
import { initKokoLaunchQueue } from './lib/kokoFileLauncher';

export default function App() {
  useEffect(() => {
    initKokoLaunchQueue();
  }, []);

  return (
    <>
      <KoriHelloWorldStudio />
      <OfflineIndicator />
    </>
  );
}
