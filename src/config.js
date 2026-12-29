// Публічні дані проєкту Supabase "shashky".
// Ключ publishable створений саме для коду сайту: ним не можна прочитати таблиці, лише викликати функції sh_* з supabase/shashky.sql
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL ?? 'https://suxkgtddgcnfimrekehw.supabase.co';
export const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_KEY ?? 'sb_publishable_nj_XDtYIpZ1OOOUDBUlYPg_13HTM-6P';
export const ONLINE = Boolean(SUPABASE_URL && SUPABASE_KEY);
