INSERT INTO app.poems (id, title, author, body)
VALUES ('welcome', 'A beginning', 'Poetry Quest', E'An empty page, an open door.\nA word becomes a little more.')
ON CONFLICT (id) DO NOTHING;
