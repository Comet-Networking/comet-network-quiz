import { createApp } from './app';
import { parsePort } from './config';
import { createProductionApp } from './production';

const production = process.env.NODE_ENV === 'production';
const app = production ? await createProductionApp() : createApp();
// Bind all interfaces so players on the same LAN can connect by IP.
app.listen({ hostname: '0.0.0.0', port: parsePort(process.env['PORT']) });
console.info(
  `Comet quiz ${production ? 'production' : 'development'} server ready`,
);
