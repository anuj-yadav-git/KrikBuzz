CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE matches (
  id text PRIMARY KEY,
  home_team text NOT NULL,
  away_team text NOT NULL,
  last_seq bigint NOT NULL DEFAULT 0,
  last_ball_at timestamptz
);
CREATE TABLE innings (
  match_id text NOT NULL REFERENCES matches(id),
  number integer NOT NULL CHECK (number > 0),
  batting_team text NOT NULL,
  PRIMARY KEY (match_id, number)
);
CREATE TABLE balls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id),
  innings integer NOT NULL,
  over_number integer NOT NULL CHECK (over_number >= 0),
  seq bigint NOT NULL CHECK (seq > 0),
  batter text NOT NULL,
  bowler text NOT NULL,
  runs integer NOT NULL CHECK (runs >= 0),
  extras integer NOT NULL CHECK (extras >= 0),
  extra_type text CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
  wicket boolean NOT NULL,
  legal boolean NOT NULL,
  commentary text,
  commentary_source text CHECK (commentary_source IN ('template', 'factual', 'ai_generated')),
  score jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (match_id, innings) REFERENCES innings(match_id, number),
  UNIQUE (match_id, seq)
);
CREATE TABLE predictions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  match_id text NOT NULL REFERENCES matches(id),
  innings integer NOT NULL,
  over_number integer NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points integer,
  UNIQUE (user_id, match_id, innings, over_number)
);
CREATE TABLE chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  match_id text NOT NULL REFERENCES matches(id),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_match_time ON chat_messages(match_id, created_at);
CREATE TABLE commentary_jobs (
  ball_id bigint PRIMARY KEY REFERENCES balls(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  retries integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO matches(id, home_team, away_team) VALUES ('demo', 'Mumbai Meteors', 'Delhi Falcons');
