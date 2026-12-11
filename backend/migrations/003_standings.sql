ALTER TABLE attempts ADD COLUMN nickname_hidden boolean NOT NULL DEFAULT false;

CREATE VIEW live_standings AS
SELECT r.attempt_id, r.competition_id, r.university, r.points,
       CASE WHEN c.ranking_mode='combined' THEN 'combined' ELSE r.university END AS board,
       (rank() OVER ranks)::int AS place,
       (count(*) OVER peers)::int AS peers
FROM quiz_results r JOIN competitions c ON c.id=r.competition_id
WHERE r.mode='competition' AND r.correct>0 AND r.finished_at<=c.closes_at
WINDOW ranks AS (PARTITION BY r.competition_id, CASE WHEN c.ranking_mode='combined' THEN 'combined' ELSE r.university END
                 ORDER BY r.points DESC, r.correct DESC, r.correct_ms),
       peers AS (PARTITION BY r.competition_id, CASE WHEN c.ranking_mode='combined' THEN 'combined' ELSE r.university END,
                 r.points, r.correct, r.correct_ms);

CREATE TABLE final_standings (
  competition_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  university text NOT NULL,
  board text NOT NULL,
  place integer NOT NULL,
  peers integer NOT NULL,
  points integer NOT NULL,
  PRIMARY KEY (competition_id, attempt_id),
  FOREIGN KEY (competition_id, attempt_id) REFERENCES attempts(competition_id, id) ON DELETE CASCADE
);

CREATE TABLE prize_draws (
  competition_id uuid NOT NULL REFERENCES competitions(id),
  board text NOT NULL,
  place integer NOT NULL,
  resolved_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL,
  PRIMARY KEY (competition_id, board, place)
);

CREATE VIEW competition_standings AS
SELECT l.competition_id,l.attempt_id,l.university,l.board,l.place,l.peers,l.points
FROM live_standings l JOIN competitions c ON c.id=l.competition_id WHERE c.finalised_at IS NULL
UNION ALL
SELECT competition_id,attempt_id,university,board,place,peers,points FROM final_standings;

ALTER TABLE question_banks ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE question_banks SET is_demo=true WHERE kind='competition' AND (
  id IN (SELECT bank_id FROM competitions WHERE is_demo)
  OR NOT EXISTS (SELECT 1 FROM questions WHERE bank_id=question_banks.id AND code !~ '^D-T[0-9]+$')
);
