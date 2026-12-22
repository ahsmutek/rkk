import 'tailwindcss/tailwind.css';
import 'styles/index.css';
import { useEffect } from 'react';
import { startOffline } from 'offline/startOffline';
import useTheme from 'utils/useTheme';

function MyApp({ Component, pageProps }) {
  useTheme();
  useEffect(() => startOffline(), []);

  return <Component {...pageProps} />;
}

export default MyApp;
