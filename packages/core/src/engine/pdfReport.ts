import { IntermediateTopology } from '../schema/intermediateSchema';
import { PE_ENGINEERING_DISCLAIMER } from './compliance';
import {
  evaluatePreChangeValidation,
  IntermediateEvalOptions,
  PatchMove,
  PreChangeValidationResult,
  ValidationVerdict,
} from './intermediateEngine';
import { canonicalizeJson, sha256Hex } from '../utils/hash';

export interface PdfReportOptions {
  generatedAt?: string;
  ticketRef?: string;
}

export interface RollupRackSummary {
  rackId: string;
  rackName: string;
  verdict: ValidationVerdict;
  headline: string;
  activeKw: number;
  apparentKva: number;
  trippedBreakers: number;
  hardShutdowns: number;
  spofCount: number;
}

export interface RollupSummary {
  rackCount: number;
  passCount: number;
  warningCount: number;
  failCount: number;
  overallVerdict: ValidationVerdict;
  totalActiveKw: number;
  totalApparentKva: number;
  racks: RollupRackSummary[];
}

export function buildRollupSummary(
  racks: IntermediateTopology[],
  options: Omit<IntermediateEvalOptions, 'failedFeedGroups' | 'failedFeedIds'> = {}
): RollupSummary {
  const rank: Record<ValidationVerdict, number> = { PASS: 0, WARNING: 1, FAIL: 2 };
  let overallVerdict: ValidationVerdict = 'PASS';
  let passCount = 0;
  let warningCount = 0;
  let failCount = 0;
  let totalActiveKw = 0;
  let totalApparentKva = 0;

  const summaries: RollupRackSummary[] = racks.map((topo) => {
    const val = evaluatePreChangeValidation(topo, options);
    if (rank[val.overallVerdict] > rank[overallVerdict]) {
      overallVerdict = val.overallVerdict;
    }
    if (val.overallVerdict === 'PASS') passCount++;
    else if (val.overallVerdict === 'WARNING') warningCount++;
    else failCount++;

    totalActiveKw += val.steadyState.totalActiveKw;
    totalApparentKva += val.steadyState.totalApparentKva;

    const worstEval =
      val.worstScenarioKey === 'STEADY_STATE'
        ? val.steadyState
        : val.n1Scenarios[val.worstScenarioKey] ?? val.steadyState;

    return {
      rackId: String(topo.source.rack_id ?? topo.source.rack_name),
      rackName: topo.source.rack_name,
      verdict: val.overallVerdict,
      headline: val.headline,
      activeKw: val.steadyState.totalActiveKw,
      apparentKva: val.steadyState.totalApparentKva,
      trippedBreakers: worstEval.trippedBreakerCount,
      hardShutdowns: worstEval.hardShutdownCount,
      spofCount: val.steadyState.spofDevices.length,
    };
  });

  return {
    rackCount: racks.length,
    passCount,
    warningCount,
    failCount,
    overallVerdict,
    totalActiveKw,
    totalApparentKva,
    racks: summaries,
  };
}

function pdfEscape(raw: string): string {
  // Convert to printable ASCII range supported by standard Type1 Helvetica fonts
  const ascii = raw
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u00b0/g, ' deg')
    .replace(/[^\x20-\x7e]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars = 88): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let curr = '';
  for (const word of words) {
    if (!curr) {
      curr = word;
    } else if (curr.length + 1 + word.length <= maxChars) {
      curr += ` ${word}`;
    } else {
      lines.push(curr);
      curr = word;
    }
  }
  if (curr) lines.push(curr);
  return lines.length > 0 ? lines : [''];
}

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

interface PdfLine {
  text: string;
  bold?: boolean;
  mono?: boolean;
  size?: number;
  spaceAfter?: number;
}

/**
 * Pure TypeScript, zero-dependency PDF 1.4 generator producing an ITIL-ready
 * Change Ticket Power Failover & Phase Balance validation report.
 */
export function buildChangeTicketPdfBytes(
  topology: IntermediateTopology,
  validation: PreChangeValidationResult,
  moves: PatchMove[] = [],
  options: PdfReportOptions = {}
): Uint8Array {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const topologyHash = sha256Hex(canonicalizeJson(topology));

  const lines: PdfLine[] = [];
  const pushHeading = (text: string) => lines.push({ text, bold: true, size: 11, spaceAfter: 4 });
  const pushBody = (text: string, size = 8.5, bold = false) => {
    for (const part of wrapText(text, size >= 10 ? 74 : 94)) {
      lines.push({ text: part, bold, size, spaceAfter: 1.5 });
    }
  };
  const pushPreformatted = (text: string, size = 7.5, bold = false) => {
    lines.push({ text, bold, mono: true, size, spaceAfter: 1.5 });
  };

  lines.push({ text: 'wyesim ITIL Change Ticket - Power Failover Report', bold: true, size: 15, spaceAfter: 4 });
  lines.push({ text: `Generated: ${generatedAt}${options.ticketRef ? `  |  Ticket: ${options.ticketRef}` : ''}`, size: 8.5, spaceAfter: 2 });
  lines.push({
    text: `Scope: ${topology.source.rack_name} (${topology.source.platform}${topology.source.version ? ` ${topology.source.version}` : ''})  |  Profile: ${validation.steadyState.complianceProfile}  |  Ambient: ${validation.steadyState.ambientTempC} C  |  Cable Factor: ${validation.steadyState.cableDeratingFactor.toFixed(2)}`,
    size: 8.5,
    spaceAfter: 2,
  });
  lines.push({ text: `Input Topology SHA-256: ${topologyHash}`, size: 7.5, spaceAfter: 8 });

  pushHeading(`1. Executive Verdict: ${validation.overallVerdict}`);
  pushBody(validation.headline, 9, true);
  pushBody(
    `Active Power: ${validation.steadyState.totalActiveKw.toFixed(2)} kW  |  Apparent Power: ${validation.steadyState.totalApparentKva.toFixed(2)} kVA  |  Feeds: ${topology.feeds.length}  |  PDUs: ${topology.pdus.length}  |  Devices: ${topology.devices.length}`,
    8.5
  );
  lines.push({ text: '', size: 4, spaceAfter: 4 });

  pushHeading('2. Scenario Matrix (Steady-State & N-1 Failover)');
  pushPreformatted('Scenario             Verdict   Trips  Shutdowns  Throttled  Active kW  Apparent kVA', 7.5, true);
  const scenarios: Array<[string, PreChangeValidationResult['steadyState']]> = [
    ['STEADY_STATE', validation.steadyState],
    ...Object.entries(validation.n1Scenarios),
  ];
  for (const [key, ev] of scenarios) {
    const row = `${key.padEnd(20)} ${ev.verdict.padEnd(9)} ${String(ev.trippedBreakerCount).padEnd(6)} ${String(ev.hardShutdownCount).padEnd(10)} ${String(ev.throttledCount).padEnd(10)} ${ev.totalActiveKw.toFixed(2).padEnd(10)} ${ev.totalApparentKva.toFixed(2)}`;
    pushPreformatted(row, 7.5, false);
  }
  lines.push({ text: '', size: 4, spaceAfter: 4 });

  pushHeading(`3. Proposed Patching Diff Plan (${moves.length} Move(s))`);
  if (moves.length === 0) {
    pushBody('No cable moves proposed in this snapshot.', 8.5);
  } else {
    pushPreformatted('Device               PSU     From (PDU/Outlet/Leg)       To (PDU/Outlet/Leg)         Amps', 7.0, true);
    for (const m of moves.slice(0, 30)) {
      const fromStr = `${m.current_pdu}/${m.current_outlet}/${m.current_leg}`.slice(0, 26).padEnd(27);
      const toStr = `${m.target_pdu}/${m.target_outlet}/${m.target_leg}`.slice(0, 26).padEnd(27);
      const devStr = m.device.slice(0, 19).padEnd(20);
      const psuStr = m.psu_port.slice(0, 6).padEnd(7);
      pushPreformatted(`${devStr} ${psuStr} ${fromStr} ${toStr} ${m.delta_amps.toFixed(2)}A`, 7.0);
    }
    if (moves.length > 30) {
      pushBody(`... (${moves.length - 30} additional moves omitted; export CSV for full checklist.)`, 7.5);
    }
  }
  lines.push({ text: '', size: 4, spaceAfter: 4 });

  pushHeading('4. Warnings, Unmodeled Nodes & Engineering Advisories');
  if (
    validation.warnings.length === 0 &&
    topology.unmodeled_nodes.length === 0 &&
    validation.advisories.length === 0
  ) {
    pushBody('None recorded.', 8.5);
  } else {
    for (const w of validation.warnings) {
      pushBody(`[WARN:${w.code}] ${w.message}`, 7.8);
    }
    for (const u of topology.unmodeled_nodes) {
      pushBody(`[UNMODELED:${u.kind}] ${u.name}: ${u.reason}`, 7.8);
    }
    for (const a of validation.advisories) {
      pushBody(`[ADVISORY:${a.code}] ${a.message}`, 7.8);
    }
  }
  lines.push({ text: '', size: 4, spaceAfter: 6 });

  pushHeading('5. Professional Engineering Disclaimer');
  pushBody(PE_ENGINEERING_DISCLAIMER, 7.5);

  // Paginate onto US Letter (612 x 792 pt)
  const pageHeight = 792;
  const topY = 752;
  const bottomY = 44;
  const pages: string[][] = [];
  let currentOps: string[] = [];
  let y = topY;

  for (const line of lines) {
    const size = line.size ?? 9;
    const step = size * 1.28 + (line.spaceAfter ?? 0);
    if (y - step < bottomY && currentOps.length > 0) {
      pages.push(currentOps);
      currentOps = [];
      y = topY;
    }
    if (line.text) {
      const fontKey = line.mono ? (line.bold ? '/F4' : '/F3') : line.bold ? '/F2' : '/F1';
      currentOps.push(`BT ${fontKey} ${size} Tf 40 ${y.toFixed(1)} Td (${pdfEscape(line.text)}) Tj ET`);
    }
    y -= step;
  }
  if (currentOps.length > 0) {
    pages.push(currentOps);
  }

  // Assemble PDF 1.4 objects with exact byte offsets
  const objs: string[] = [];
  const addObj = (body: string): number => {
    objs.push(body);
    return objs.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const fontMonoId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const fontMonoBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>');

  const pageIds: number[] = [];
  for (let p = 0; p < pages.length; p++) {
    const ops = [
      ...pages[p],
      `BT /F1 7 Tf 40 26 Td (wyesim v2.0 Change Ticket Report - Page ${p + 1} of ${pages.length}) Tj ET`,
    ];
    const stream = `${ops.join('\n')}\n`;
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 ${pageHeight}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontMonoId} 0 R /F4 ${fontMonoBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encodeAscii(pdf);
}
