/**
 * Confere a demonstração odontológica (PULSO_DEMO_ODONTO=1): roda num banco em memória
 * e verifica clínica, tabela, planos (conta das parcelas), periogramas e retornos.
 */
import assert from "node:assert/strict";
process.env.PULSO_DEMO = "1";
process.env.PULSO_DEMO_ODONTO = "1";
process.env.PULSO_QUIET_SEED = "1";
process.env.PULSO_DEMO_PASSWORD = "teste-demo-odonto";

const { openDatabase } = await import("../server/db.mjs");
const { seedDatabase } = await import("../server/seed.mjs");
const { applyDentalDemo, DENTAL_CLINIC_NAME, DEMO_CLINIC_ID } = await import("../server/demo-odonto.mjs");
const { ensureDemoDay } = await import("../server/demo-day.mjs");

let ok = 0;
let fail = 0;
function t(name, fn) {
  try {
    fn();
    ok += 1;
    console.log(`  [OK] ${name}`);
  } catch (err) {
    fail += 1;
    console.log(`  [FAIL] ${name}: ${err.message}`);
  }
}

const db = openDatabase(":memory:");
seedDatabase(db, { withDemoUser: true });
const applied = applyDentalDemo(db);

console.log("\n=== DEMO ODONTOLÓGICA ===\n");
t("Aplica uma vez e não reaplica", () => {
  assert.equal(applied, true);
  assert.equal(applyDentalDemo(db), false);
  assert.equal(db.prepare("SELECT name FROM clinics WHERE id = ?").get(DEMO_CLINIC_ID).name, DENTAL_CLINIC_NAME);
});
t("Só procedimentos odontológicos ativos, todos com preço e TUSS conferido ou vazio", () => {
  const rows = db.prepare("SELECT * FROM services WHERE clinic_id = ? AND active = 1").all(DEMO_CLINIC_ID);
  assert.ok(rows.length >= 30);
  for (const r of rows) {
    assert.ok(r.catalog_key, `${r.name} sem catalog_key`);
    assert.ok(r.price_cents > 0, `${r.name} sem preço`);
    assert.ok(r.deposit_cents <= r.price_cents);
  }
});
t("Pix da demo usa chave inexistente e nenhum código Pix antigo sobra", () => {
  const c = db.prepare("SELECT pix_key FROM clinics WHERE id = ?").get(DEMO_CLINIC_ID);
  assert.equal(c.pix_key, "pix@sorrisovivo.exemplo");
  for (const tbl of ["appointments", "transactions", "proposals"]) {
    const n = db.prepare(`SELECT COUNT(*) n FROM ${tbl} WHERE clinic_id = ? AND pix_payload LIKE '%38492014000185%'`).get(DEMO_CLINIC_ID).n;
    assert.equal(n, 0, tbl);
  }
});
t("Dentistas com CBO de cirurgião-dentista e especialidade odontologia", () => {
  for (const p of db.prepare("SELECT * FROM professionals WHERE clinic_id = ?").all(DEMO_CLINIC_ID)) {
    assert.match(p.cbo_code, /^2232\d\d$/);
    assert.equal(p.specialty_key, "odontologia");
  }
});
t("Nada médico sobra: sem evolução médica, sem proposta antiga, agenda só com procedimentos odonto", () => {
  assert.equal(db.prepare("SELECT COUNT(*) n FROM clinical_notes WHERE clinic_id = ? AND specialty_key <> 'odontologia'").get(DEMO_CLINIC_ID).n, 0);
  const bad = db.prepare("SELECT a.title FROM appointments a LEFT JOIN services s ON s.id = a.service_id WHERE a.clinic_id = ? AND (s.catalog_key IS NULL OR s.catalog_key = '')").all(DEMO_CLINIC_ID);
  assert.deepEqual(bad, []);
  const tx = db.prepare("SELECT description FROM transactions WHERE clinic_id = ? AND (description LIKE '%Cardio%' OR description LIKE '%Check-up%' OR description LIKE '%ECG%' OR description LIKE '%Metab%')").all(DEMO_CLINIC_ID);
  assert.deepEqual(tx, []);
});
t("Planos: total = soma dos itens; final = total − desconto; parcelas somam o final", () => {
  const props = db.prepare("SELECT * FROM proposals WHERE clinic_id = ?").all(DEMO_CLINIC_ID);
  assert.equal(props.length, 5);
  for (const p of props) {
    const items = JSON.parse(p.items_json);
    const soma = items.reduce((a, it) => a + it.qty * it.unit_cents, 0);
    assert.equal(p.total_cents, soma, p.title);
    assert.equal(p.final_cents, p.total_cents - p.discount_cents, p.title);
    if (p.status === "accepted") {
      const parcelas = db.prepare("SELECT SUM(amount_cents) s FROM transactions WHERE proposal_id = ?").get(p.id).s;
      assert.equal(parcelas, p.final_cents, `parcelas de ${p.title}`);
    }
  }
});
t("Plano do Ricardo: R$ 3.960 − R$ 200 = R$ 3.760; entrada R$ 800 paga + 6 parcelas; 2 de 6 feitos", () => {
  const p = db.prepare("SELECT * FROM proposals WHERE clinic_id = ? AND patient_id = 'pat_02'").get(DEMO_CLINIC_ID);
  assert.equal(p.total_cents, 396000);
  assert.equal(p.final_cents, 376000);
  const tx = db.prepare("SELECT amount_cents, status FROM transactions WHERE proposal_id = ? ORDER BY due_date, rowid").all(p.id);
  assert.equal(tx.length, 7);
  assert.deepEqual({ ...tx[0] }, { amount_cents: 80000, status: "paid" });
  assert.equal(p.treatment_status, "in_progress");
  assert.equal(JSON.parse(p.items_json).filter((i) => i.status === "done").length, 2);
});
t("Periogramas finalizados com diagnóstico calculado", () => {
  const rows = db.prepare("SELECT summary_json FROM periogramas WHERE clinic_id = ? AND status = 'finalized'").all(DEMO_CLINIC_ID);
  assert.equal(rows.length, 2);
  for (const r of rows) assert.ok(JSON.parse(r.summary_json).diagnostico, "sem diagnóstico");
});
t("Retornos: 3 pacientes sem consulta futura", () => {
  for (const pid of ["pat_01", "pat_07", "pat_08"]) {
    const n = db.prepare("SELECT COUNT(*) n FROM appointments WHERE patient_id = ? AND starts_at > ?").get(pid, new Date().toISOString()).n;
    assert.equal(n, 0, pid);
  }
});
t("Dia demo odontológico: só procedimentos da tabela e sem paciente repetido", () => {
  const n = ensureDemoDay(db);
  assert.ok(n > 0);
  const rows = db.prepare("SELECT a.patient_id, s.catalog_key FROM appointments a JOIN services s ON s.id = a.service_id WHERE a.id LIKE 'apt_demo_%'").all();
  for (const r of rows) assert.ok(r.catalog_key);
  assert.equal(new Set(rows.map((r) => r.patient_id)).size, rows.length);
  for (const pid of ["pat_01", "pat_07", "pat_08"]) assert.ok(!rows.some((r) => r.patient_id === pid), `${pid} na agenda`);
});

console.log(`\nDemo odontológica: ${ok} passou, ${fail} falhou.\n`);
process.exit(fail ? 1 : 0);
