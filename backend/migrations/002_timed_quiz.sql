ALTER TABLE competitions ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE attempts ADD COLUMN session_hash text UNIQUE;
ALTER TABLE attempt_questions ADD COLUMN elapsed_ms integer CHECK (elapsed_ms BETWEEN 0 AND 20000);
CREATE INDEX attempts_event_idx ON attempts (competition_id, finished_at);

-- One row per completed attempt. The same definition feeds both the personal
-- result and the future public standings without exposing contact details.
CREATE VIEW quiz_results AS
SELECT a.id AS attempt_id, a.competition_id, a.mode, a.nickname, e.university,
       a.finished_at, a.question_count, sum(q.points)::int AS points,
       count(*) FILTER (WHERE q.points > 0)::int AS correct,
       coalesce(sum(q.elapsed_ms) FILTER (WHERE q.points > 0), 0)::int AS correct_ms
FROM attempts a JOIN attempt_questions q ON q.attempt_id = a.id
LEFT JOIN entry_codes e ON e.id = a.entry_code_id
WHERE a.finished_at IS NOT NULL AND a.mode <> 'test'
GROUP BY a.id, e.university;
