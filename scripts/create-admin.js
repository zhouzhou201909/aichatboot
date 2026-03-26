const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcryptjs')

const prisma = new PrismaClient()

async function main() {
  console.log('Creating admin user...')

  const hashedPassword = await bcrypt.hash('admin', 12)

  const admin = await prisma.user.upsert({
    where: { email: 'admin@chatbot.com' },
    update: {},
    create: {
      email: 'admin@chatbot.com',
      username: 'admin',
      password: hashedPassword,
      name: 'Administrator',
      role: 'ADMIN',
    },
  })

  console.log('✅ Admin user created!')
  console.log('   Username: admin')
  console.log('   Password: admin')
  console.log('   Role: ADMIN')
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })