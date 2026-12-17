-- Run this once in Supabase SQL Editor for the Netlify deployment.
-- The email_otps table and its RLS setting already exist from the initial setup.
ALTER TABLE public.email_otps
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

-- Required for one active OTP row per email and PostgREST upsert.
CREATE UNIQUE INDEX IF NOT EXISTS email_otps_email_unique
  ON public.email_otps (email);

-- Persistent, per-email send limit. The function atomically allows at most
-- 5 OTP requests in a rolling 15-minute window.
CREATE TABLE IF NOT EXISTS public.email_otp_rate_limits (
  email TEXT PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE public.email_otp_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_email_otp_send_limit(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  allowed BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.email_otp_rate_limits AS limits (email, window_started_at, send_count)
  VALUES (lower(p_email), NOW(), 1)
  ON CONFLICT (email) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at < NOW() - INTERVAL '15 minutes' THEN NOW()
          ELSE limits.window_started_at
        END,
        send_count = CASE
          WHEN limits.window_started_at < NOW() - INTERVAL '15 minutes' THEN 1
          ELSE limits.send_count + 1
        END
  RETURNING send_count <= 5 INTO allowed;
  RETURN allowed;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_email_otp_send_limit(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_email_otp_send_limit(TEXT) TO service_role;
