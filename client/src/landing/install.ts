export const REPO_URL = 'https://github.com/ashanviii/Conclave';

export const INSTALL = [`git clone ${REPO_URL}.git`, 'cd Conclave', 'npm install', 'npm run build', 'npm start'];

/** True for the hosted website build (Vercel), which has no server behind it. */
export const STATIC_SITE = import.meta.env.VITE_STATIC_SITE === '1';
