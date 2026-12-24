import { PrismaClient } from "@prisma/client";
import { syncRbac } from "../src/lib/rbac/seed";

/** Đồng bộ catalog RBAC + backfill UserRole từ User.role cũ. Idempotent, chạy lại an toàn. */
const prisma = new PrismaClient();
syncRbac(prisma)
  .then((r) => {
    console.log(
      `RBAC sync OK: ${r.permissions} permission, ${r.roles} role, backfill ${r.backfilledUsers} user`,
    );
    if (r.unknownLegacyUsers.length) {
      console.warn("User có role cũ không hợp lệ, chưa gán role (admin xử lý tay):", r.unknownLegacyUsers);
    }
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
