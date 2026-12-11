ALTER TABLE attempts ADD COLUMN university text CHECK (university IN ('UEW','Saxion'));

UPDATE attempts a SET university=e.university
FROM entry_codes e WHERE e.id=a.entry_code_id;

ALTER TABLE attempts DROP CONSTRAINT attempts_check;
ALTER TABLE attempts ADD CONSTRAINT attempt_participant_details CHECK (
    (mode='competition' AND competition_id IS NOT NULL AND university IS NOT NULL
      AND email IS NOT NULL AND nickname IS NOT NULL)
    OR (mode<>'competition' AND competition_id IS NULL AND university IS NULL
      AND email IS NULL AND nickname IS NULL)
);

CREATE OR REPLACE VIEW quiz_results AS
SELECT a.id AS attempt_id, a.competition_id, a.mode, a.nickname, a.university,
       a.finished_at, a.question_count, sum(q.points)::int AS points,
       count(*) FILTER (WHERE q.points > 0)::int AS correct,
       coalesce(sum(q.elapsed_ms) FILTER (WHERE q.points > 0), 0)::int AS correct_ms
FROM attempts a JOIN attempt_questions q ON q.attempt_id = a.id
WHERE a.finished_at IS NOT NULL AND a.mode <> 'test'
GROUP BY a.id;

ALTER TABLE attempts DROP COLUMN entry_code_id;
DROP TABLE entry_codes;

CREATE TABLE winner_mail (
  competition_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('sending','accepted','failed','uncertain')),
  tries integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  provider_request text,
  provider_email text,
  PRIMARY KEY (competition_id, attempt_id),
  FOREIGN KEY (competition_id, attempt_id) REFERENCES winners(competition_id, attempt_id) ON DELETE CASCADE
);
