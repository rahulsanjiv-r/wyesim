import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO_ROOT = path.resolve(process.cwd());
const CLI_PATH = path.join(REPO_ROOT, 'scripts', 'wyesim-cli.ts');

const IMBALANCED_TOPOLOGY = {
  schema_version: '1.0',
  source: { platform: 'netbox', version: '4.7.0', rack_id: 7, rack_name: 'R7-CLI', include_planned: true },
  compliance_profile: 'NEC_80',
  ambient_temp_c: 35,
  cable_derating_factor: 1.0,
  feeds: [
    { id: 'fa', name: 'Feed A', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'A' },
    { id: 'fb', name: 'Feed B', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'B' },
  ],
  pdus: [
    {
      id: 'pa',
      name: 'PDU-A',
      upstream_type: 'feed',
      upstream_id: 'fa',
      rated_amps: 60,
      breakers: [
        { id: 'B1', leg: 'L1', rating_a: 20 },
        { id: 'B2', leg: 'L2', rating_a: 20 },
        { id: 'B3', leg: 'L3', rating_a: 20 },
      ],
      outlets: [
        { name: 'O1', leg: 'L1', breaker_id: 'B1', socket_type: 'C19' },
        { name: 'O2', leg: 'L1', breaker_id: 'B1', socket_type: 'C19' },
        { name: 'O3', leg: 'L2', breaker_id: 'B2', socket_type: 'C19' },
        { name: 'O4', leg: 'L3', breaker_id: 'B3', socket_type: 'C19' },
      ],
    },
    {
      id: 'pb',
      name: 'PDU-B',
      upstream_type: 'feed',
      upstream_id: 'fb',
      rated_amps: 60,
      breakers: [
        { id: 'B1', leg: 'L1', rating_a: 20 },
        { id: 'B2', leg: 'L2', rating_a: 20 },
        { id: 'B3', leg: 'L3', rating_a: 20 },
      ],
      outlets: [
        { name: 'O1', leg: 'L1', breaker_id: 'B1', socket_type: 'C19' },
        { name: 'O2', leg: 'L1', breaker_id: 'B1', socket_type: 'C19' },
        { name: 'O3', leg: 'L2', breaker_id: 'B2', socket_type: 'C19' },
        { name: 'O4', leg: 'L3', breaker_id: 'B3', socket_type: 'C19' },
      ],
    },
  ],
  devices: [
    {
      id: 'd1',
      name: 'gpu-1',
      plug_type: 'C19',
      psus: [
        { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
        { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
      ],
    },
    {
      id: 'd2',
      name: 'gpu-2',
      plug_type: 'C19',
      psus: [
        { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
        { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
      ],
    },
    {
      id: 'd3',
      name: 'gpu-3',
      plug_type: 'C19',
      psus: [
        { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: 1200, power_factor: 0.95 },
        { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: 1200, power_factor: 0.95 },
      ],
    },
  ],
  unmodeled_nodes: [],
  warnings: [],
  advisories: [],
};

test('CLI stdin Intermediate Schema gate exits 1 on FAIL and 0 with --balance + exports PDF & CSV', () => {
  const failRun = spawnSync('npx', ['tsx', CLI_PATH, 'check', '-'], {
    input: JSON.stringify(IMBALANCED_TOPOLOGY),
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  assert.equal(failRun.status, 1, `expected exit 1, got ${failRun.status}: ${failRun.stderr}`);
  const failJson = JSON.parse(failRun.stdout);
  assert.equal(failJson.verdict, 'FAIL');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wyesim-cli-'));
  const pdfPath = path.join(tmpDir, 'ticket.pdf');
  const csvPath = path.join(tmpDir, 'diff.csv');
  try {
    const passRun = spawnSync(
      'npx',
      ['tsx', CLI_PATH, 'check', '-', '--balance', '--export-pdf', pdfPath, '--export-csv', csvPath, '--ticket-ref', 'CHG-99'],
      { input: JSON.stringify(IMBALANCED_TOPOLOGY), encoding: 'utf8', cwd: REPO_ROOT }
    );
    assert.equal(passRun.status, 0, `expected exit 0, got ${passRun.status}: ${passRun.stderr}`);
    const passJson = JSON.parse(passRun.stdout);
    assert.equal(passJson.verdict, 'PASS');
    assert.ok(passJson.moves >= 2);

    const pdfHead = fs.readFileSync(pdfPath, 'ascii').slice(0, 8);
    assert.equal(pdfHead, '%PDF-1.4');
    const csvText = fs.readFileSync(csvPath, 'utf8');
    assert.ok(csvText.startsWith('device,psu_port,current_pdu'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI --netbox-url forwards Bearer nbt_ token and X-NetBox-Branch header', async () => {
  let seenAuth = '';
  let seenBranch = '';
  let seenPath = '';

  const server = http.createServer((req, res) => {
    seenAuth = String(req.headers.authorization ?? '');
    seenBranch = String(req.headers['x-netbox-branch'] ?? '');
    seenPath = String(req.url ?? '');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(IMBALANCED_TOPOLOGY));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync(
      'npx',
      [
        'tsx',
        CLI_PATH,
        'check',
        '--netbox-url',
        `http://127.0.0.1:${port}`,
        '--rack-id',
        '7',
        '--token',
        'nbt_demo123',
        '--branch',
        'feat-ai-pod',
        '--balance',
      ],
      { cwd: REPO_ROOT }
    );
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.verdict, 'PASS');
    assert.equal(seenAuth, 'Bearer nbt_demo123');
    assert.equal(seenBranch, 'feat-ai-pod');
    assert.ok(seenPath.startsWith('/api/plugins/wyesim/racks/7/topology/'));
  } finally {
    server.close();
  }
});
