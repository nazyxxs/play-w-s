// Публічні дані проєкту Supabase. Поки порожні, на сайті є лише гра на одному екрані.
// Ключ потрібен саме publishable: ним не можна прочитати таблиці, лише викликати функції sh_* з supabase/shashky.sql
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_KEY ?? '';
export const ONLINE = Boolean(SUPABASE_URL && SUPABASE_KEY);
