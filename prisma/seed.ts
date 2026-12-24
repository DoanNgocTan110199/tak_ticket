import { PrismaClient } from "@prisma/client";
import { syncRbac } from "../src/lib/rbac/seed";
import { randomBytes, scryptSync } from "crypto";

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

async function main() {
  const site = await prisma.site.upsert({
    where: { id: "site-demo" },
    create: { id: "site-demo", name: "Khu vui chơi demo", timezone: "Asia/Ho_Chi_Minh" },
    update: { name: "Khu vui chơi demo" },
  });

  const agent = await prisma.agent.upsert({
    where: { code: "DL01" },
    create: {
      code: "DL01",
      name: "Đại lý Demo",
      status: "approved",
      creditLimit: 10_000_000,
      creditUsed: 0,
      discountPercent: 8,
    },
    update: { status: "approved" },
  });

  const customer = await prisma.customer.upsert({
    where: { code: "KH0001" },
    create: {
      code: "KH0001",
      name: "Khách demo",
      phone: "0900000001",
      email: "khach@demo.local",
      memberNo: "HV001",
      memberActive: true,
      cardCode: "3959743778",
    },
    update: {},
  });

  // RBAC-5: không seed mật khẩu đoán được. Mật khẩu từ env SEED_<USERNAME>_PASSWORD
  // hoặc tạm ngẫu nhiên in một lần + bắt đổi lần đầu. Production chỉ tạo admin
  // (SEED_DEMO_USERS=1 mới tạo thêm user demo). User đã có không bị reset mật khẩu.
  const demoUsers = [
    { username: "admin", name: "Quản trị", role: "admin" },
    { username: "cashier", name: "Thu ngân", role: "cashier" },
    { username: "operator", name: "Soát vé", role: "operator" },
    { username: "tech", name: "Kỹ thuật", role: "tech" },
    { username: "agent", name: "Đại lý", role: "agent", agentId: agent.id },
    { username: "customer", name: "Khách", role: "customer", customerId: customer.id },
  ];
  const seedUsers = process.env.NODE_ENV === "production" && process.env.SEED_DEMO_USERS !== "1"
    ? demoUsers.filter((u) => u.username === "admin")
    : demoUsers;
  for (const u of seedUsers) {
    const existing = await prisma.user.findUnique({ where: { username: u.username } });
    if (existing) continue;
    const envPassword = process.env[`SEED_${u.username.toUpperCase()}_PASSWORD`]?.trim();
    const password = envPassword || `Tk${randomBytes(9).toString("base64url")}9`;
    await prisma.user.create({
      data: {
        username: u.username,
        passwordHash: hashPassword(password),
        mustChangePassword: true,
        name: u.name,
        role: u.role,
        siteId: site.id,
        agentId: u.agentId ?? null,
        customerId: u.customerId ?? null,
        mfaEnabled: u.role === "admin" || u.role === "tech",
      },
    });
    if (!envPassword) console.log(`[seed] Tài khoản ${u.username} mật khẩu tạm (chỉ hiện lần này): ${password}`);
  }

  const day = await prisma.ticketProduct.upsert({
    where: { code: "DAY" },
    create: {
      siteId: site.id,
      code: "DAY",
      name: "Vé ngày người lớn",
      kind: "single",
      maxUses: 1,
      validDays: 1,
      price: 150000,
      capacityPerSlot: 500,
      allowedGateIds: JSON.stringify(["gate-main"]),
    },
    update: { active: true },
  });
  await prisma.ticketProduct.upsert({
    where: { code: "CHILD" },
    create: {
      siteId: site.id,
      code: "CHILD",
      name: "Vé trẻ em",
      kind: "single",
      maxUses: 1,
      validDays: 1,
      price: 80000,
      capacityPerSlot: 300,
      allowedGateIds: JSON.stringify(["gate-main"]),
    },
    update: {},
  });
  await prisma.ticketProduct.upsert({
    where: { code: "MULTI3" },
    create: {
      siteId: site.id,
      code: "MULTI3",
      name: "Vé 3 lượt",
      kind: "multi",
      maxUses: 3,
      validDays: 7,
      allowReentry: true,
      price: 300000,
      capacityPerSlot: 200,
      allowedGateIds: JSON.stringify([]),
    },
    update: {},
  });

  await prisma.priceRule.deleteMany({ where: { productId: day.id, channel: "web" } });
  await prisma.priceRule.create({
    data: { productId: day.id, channel: "web", dayType: "any", price: 140000 },
  });

  await prisma.voucher.upsert({
    where: { code: "WELCOME10" },
    create: {
      code: "WELCOME10",
      discountType: "percent",
      discountValue: 10,
      maxUses: 100,
      minOrder: 0,
      active: true,
    },
    update: { active: true },
  });

  await prisma.deviceGate.upsert({
    where: { id: "gate-main" },
    create: { id: "gate-main", siteId: site.id, name: "Cổng chính", status: 1 },
    update: { name: "Cổng chính" },
  });
  await prisma.deviceController.upsert({
    where: { id: "ctrl-main" },
    create: {
      id: "ctrl-main",
      name: "TAK cổng chính",
      ipAddress: "127.0.0.1",
      port: 8000,
      deviceType: "TAK.01",
      oemCode: 23456,
      status: 1,
    },
    update: {},
  });
  await prisma.deviceFaceBox.upsert({
    where: { id: "fb-main" },
    create: {
      id: "fb-main",
      name: "FaceBox cổng chính",
      ipAddress: "127.0.0.1",
      port: 80,
      username: "admin",
      password: "admin",
      deviceId: "fb-main",
      status: 1,
    },
    update: {},
  });
  await prisma.deviceLane.upsert({
    where: { id: "lane-in" },
    create: {
      id: "lane-in",
      name: "Làn vào",
      gateId: "gate-main",
      laneType: 1,
      laneKind: "turnstile",
      controllerDeviceId: "ctrl-main",
      reader: "0",
      door: 0,
      faceBoxId: "fb-main",
      status: 1,
      sortOrder: 1,
    },
    update: { faceBoxId: "fb-main", controllerDeviceId: "ctrl-main" },
  });
  await prisma.deviceLane.upsert({
    where: { id: "lane-out" },
    create: {
      id: "lane-out",
      name: "Làn ra",
      gateId: "gate-main",
      laneType: 2,
      laneKind: "turnstile",
      controllerDeviceId: "ctrl-main",
      reader: "1",
      door: 0,
      faceBoxId: "fb-main",
      status: 1,
      sortOrder: 2,
    },
    update: {},
  });

  await prisma.stationSetting.upsert({
    where: { key: "simulateDevices" },
    create: { key: "simulateDevices", value: "true" },
    update: { value: "true" },
  });
  await prisma.stationSetting.upsert({
    where: { key: "autoCloseBarrier" },
    create: { key: "autoCloseBarrier", value: "1" },
    update: {},
  });

  const rbac = await syncRbac(prisma);
  console.log(
    `RBAC: ${rbac.permissions} permission, ${rbac.roles} role hệ thống, backfill ${rbac.backfilledUsers} user` +
      (rbac.unknownLegacyUsers.length
        ? `, CHƯA gán role (role cũ không hợp lệ): ${rbac.unknownLegacyUsers.map((u) => `${u.username}:${u.role}`).join(", ")}`
        : ""),
  );

  console.log("Seed OK — admin/admin123, cashier/cashier123, operator/operator123, tech/tech123, agent/agent123");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
