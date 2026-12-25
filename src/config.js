// Публічні дані проєкту Supabase для онлайн-кімнат. Поки порожні, режим "Онлайн" схований.
// Ключ потрібен саме publishable: ним не можна прочитати таблиці, лише викликати функції geo_* з supabase/geo.sql
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_KEY ?? '';
