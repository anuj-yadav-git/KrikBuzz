CREATE TABLE provider_usage (
  day date PRIMARY KEY,
  requests integer NOT NULL DEFAULT 0
);
CREATE INDEX balls_over ON balls(match_id, innings, over_number);
CREATE INDEX chat_user_time ON chat_messages(user_id, created_at);
CREATE TABLE ask_requests (
  user_id bigint NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ask_user_time ON ask_requests(user_id, created_at);
