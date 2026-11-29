// Runs inside Mongo's first-start initialization, in an isolated test database.
db.getSiblingDB(process.env.MONGO_INITDB_DATABASE).createUser({
  user: 'postfly_test',
  pwd: process.env.POSTFLY_TEST_PASSWORD,
  roles: [{ role: 'readWrite', db: process.env.MONGO_INITDB_DATABASE }]
})
