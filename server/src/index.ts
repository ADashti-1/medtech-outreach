import dotenv from 'dotenv';
import path from 'node:path';
import { createApp } from './app.js';

dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const port = Number(process.env.PORT || 3001);
const { app } = createApp();

app.listen(port, () => {
  console.log(`MedTech Outreach Server running at http://localhost:${port}`);
});
