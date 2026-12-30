require('dotenv').config();
const bcrypt = require('bcryptjs');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');

const seedUser = async () => {
  await connectDB();

  const email = 'arana@cmrindia.com';
  const existing = await User.findOne({ email });
  if (existing) {
    console.log('User already exists:', email);
    process.exit(0);
  }

  const hashedPassword = await bcrypt.hash('password123', 10);
  await User.create({
    name: 'Akhil Rana',
    email,
    password: hashedPassword,
    role: 'Employee'
  });

  console.log('Seeded user:', email, '(password: password123)');
  process.exit(0);
};

seedUser().catch((err) => {
  console.error(err);
  process.exit(1);
});
