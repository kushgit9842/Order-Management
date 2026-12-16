-- People who ask for an account from the landing page. The administrator reviews them and creates accounts.
CREATE TABLE invite_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  services text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invite_requests_email ON invite_requests (lower(email));
