CREATE TABLE question_banks (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('test', 'practice', 'competition')),
  checksum text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, checksum),
  UNIQUE (id, kind)
);

CREATE TABLE questions (
  bank_id integer NOT NULL REFERENCES question_banks(id),
  code text NOT NULL,
  topic text NOT NULL,
  translations jsonb NOT NULL CHECK (translations ?& ARRAY['en','pl','nl']),
  correct_option char(1) NOT NULL CHECK (correct_option IN ('A','B','C','D')),
  PRIMARY KEY (bank_id, code)
);

CREATE TABLE competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  bank_id integer NOT NULL,
  bank_kind text NOT NULL DEFAULT 'competition' CHECK (bank_kind = 'competition'),
  FOREIGN KEY (bank_id, bank_kind) REFERENCES question_banks(id, kind),
  question_count smallint NOT NULL DEFAULT 25 CHECK (question_count BETWEEN 20 AND 30),
  ranking_mode text NOT NULL DEFAULT 'combined' CHECK (ranking_mode IN ('combined','university')),
  prize_places smallint NOT NULL DEFAULT 3 CHECK (prize_places > 0),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  time_zone text NOT NULL DEFAULT 'Europe/Warsaw',
  finalised_at timestamptz,
  CHECK (closes_at > opens_at + (question_count * 20 + 60) * interval '1 second'),
  UNIQUE (id, bank_id, question_count)
);

CREATE TABLE entry_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES competitions(id),
  university text NOT NULL CHECK (university IN ('UEW','Saxion')),
  code_hash text NOT NULL UNIQUE,
  redeemed_at timestamptz,
  UNIQUE (competition_id, id)
);

CREATE TABLE attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id integer NOT NULL,
  mode text NOT NULL,
  FOREIGN KEY (bank_id, mode) REFERENCES question_banks(id, kind),
  question_count smallint NOT NULL CHECK (question_count BETWEEN 20 AND 30),
  competition_id uuid,
  entry_code_id uuid UNIQUE,
  nickname text,
  email text,
  language text NOT NULL CHECK (language IN ('en','pl','nl')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (competition_id, bank_id, question_count)
    REFERENCES competitions(id, bank_id, question_count),
  FOREIGN KEY (competition_id, entry_code_id) REFERENCES entry_codes(competition_id, id),
  CHECK ((mode = 'competition' AND competition_id IS NOT NULL AND entry_code_id IS NOT NULL
          AND email IS NOT NULL AND nickname IS NOT NULL)
      OR (mode <> 'competition' AND competition_id IS NULL AND entry_code_id IS NULL
          AND email IS NULL AND nickname IS NULL)),
  UNIQUE (id, bank_id),
  UNIQUE (competition_id, id)
);
CREATE UNIQUE INDEX one_ranked_attempt ON attempts (competition_id, lower(trim(email)))
  WHERE mode = 'competition';

-- The draw and the response share one row. A retry cannot create another answer.
CREATE TABLE attempt_questions (
  attempt_id uuid NOT NULL,
  bank_id integer NOT NULL,
  question_code text NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 30),
  option_order text NOT NULL CHECK (length(option_order) = 4 AND option_order ~ 'A'
    AND option_order ~ 'B' AND option_order ~ 'C' AND option_order ~ 'D'),
  issued_at timestamptz,
  answered_at timestamptz,
  selected_option char(1) CHECK (selected_option IN ('A','B','C','D')),
  points smallint CHECK (points BETWEEN 0 AND 120),
  FOREIGN KEY (attempt_id, bank_id) REFERENCES attempts(id, bank_id) ON DELETE CASCADE,
  FOREIGN KEY (bank_id, question_code) REFERENCES questions(bank_id, code),
  PRIMARY KEY (attempt_id, position),
  UNIQUE (attempt_id, question_code),
  CHECK (answered_at IS NULL OR (issued_at IS NOT NULL AND answered_at >= issued_at))
);

CREATE TABLE winners (
  competition_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  place smallint NOT NULL CHECK (place > 0),
  notified_at timestamptz,
  PRIMARY KEY (competition_id, attempt_id),
  FOREIGN KEY (competition_id, attempt_id) REFERENCES attempts(competition_id, id) ON DELETE CASCADE
);
