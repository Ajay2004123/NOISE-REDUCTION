-- SoundClear Supabase Schema
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT, email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$ BEGIN
  INSERT INTO public.profiles(id,full_name,email)
  VALUES(NEW.id, NEW.raw_user_meta_data->>'full_name', NEW.email);
  RETURN NEW;
END; $$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

CREATE TABLE public.processing_history (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL, file_size_bytes BIGINT,
  filter_type TEXT, cutoff_hz INTEGER, reduction_pct INTEGER,
  snr_before FLOAT, snr_after FLOAT, created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX ON public.processing_history(user_id);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own profile" ON public.profiles USING (auth.uid()=id);
CREATE POLICY "own history r" ON public.processing_history FOR SELECT USING (auth.uid()=user_id);
CREATE POLICY "own history w" ON public.processing_history FOR INSERT WITH CHECK (auth.uid()=user_id);
CREATE POLICY "own history d" ON public.processing_history FOR DELETE USING (auth.uid()=user_id);
