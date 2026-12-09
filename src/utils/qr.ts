const RS_BLOCK_TABLE: number[][] = [
  [1, 26, 16], [1, 44, 28], [1, 70, 44], [2, 50, 32], [2, 67, 43],
  [4, 43, 27], [4, 49, 31], [2, 60, 38, 2, 61, 39], [3, 58, 36, 2, 59, 37], [4, 69, 43, 1, 70, 44],
  [1, 80, 50, 4, 81, 51], [6, 58, 36, 2, 59, 37], [8, 59, 37, 1, 60, 38], [4, 64, 40, 5, 65, 41], [5, 65, 41, 5, 66, 42],
  [7, 73, 45, 3, 74, 46], [10, 74, 46, 1, 75, 47], [9, 69, 43, 4, 70, 44], [3, 70, 44, 11, 71, 45], [3, 67, 41, 13, 68, 42],
  [17, 68, 42], [17, 74, 46], [4, 75, 47, 14, 76, 48], [6, 73, 45, 14, 74, 46], [8, 75, 47, 13, 76, 48],
  [19, 74, 46, 4, 75, 47], [22, 73, 45, 3, 74, 46], [3, 73, 45, 23, 74, 46], [21, 73, 45, 7, 74, 46], [19, 75, 47, 10, 76, 48],
  [2, 74, 46, 29, 75, 47], [10, 74, 46, 23, 75, 47], [14, 74, 46, 21, 75, 47], [14, 74, 46, 23, 75, 47], [12, 75, 47, 26, 76, 48],
  [6, 75, 47, 34, 76, 48], [29, 74, 46, 14, 75, 47], [13, 74, 46, 32, 75, 47], [40, 75, 47, 7, 76, 48], [18, 75, 47, 31, 76, 48],
];

const PATTERN_POS: number[][] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78],
  [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106], [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118], [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134], [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146], [6, 30, 54, 78, 102, 126, 150], [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158], [6, 32, 58, 84, 110, 136, 162], [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170],
];

const EXP_TABLE = new Array<number>(256);
const LOG_TABLE = new Array<number>(256);
for (let i = 0; i < 8; i += 1) EXP_TABLE[i] = 1 << i;
for (let i = 8; i < 256; i += 1) {
  EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
}
for (let i = 0; i < 255; i += 1) LOG_TABLE[EXP_TABLE[i]] = i;

function gexp(n: number): number {
  let x = n;
  while (x < 0) x += 255;
  while (x >= 256) x -= 255;
  return EXP_TABLE[x];
}

function glog(n: number): number {
  return LOG_TABLE[n];
}

class Poly {
  nums: number[];
  constructor(num: number[], shift: number) {
    let offset = 0;
    while (offset < num.length && num[offset] === 0) offset += 1;
    this.nums = new Array<number>(num.length - offset + shift).fill(0);
    for (let i = 0; i < num.length - offset; i += 1) {
      this.nums[i] = num[i + offset];
    }
  }
  get(i: number): number {
    return this.nums[i];
  }
  len(): number {
    return this.nums.length;
  }
  multiply(e: Poly): Poly {
    const num = new Array<number>(this.len() + e.len() - 1).fill(0);
    for (let i = 0; i < this.len(); i += 1) {
      for (let j = 0; j < e.len(); j += 1) {
        num[i + j] ^= gexp(glog(this.get(i)) + glog(e.get(j)));
      }
    }
    return new Poly(num, 0);
  }
  mod(e: Poly): Poly {
    if (this.len() - e.len() < 0) return this;
    const ratio = glog(this.get(0)) - glog(e.get(0));
    const num = [...this.nums];
    for (let i = 0; i < e.len(); i += 1) {
      num[i] ^= gexp(glog(e.get(i)) + ratio);
    }
    return new Poly(num, 0).mod(e);
  }
}

function getEcPoly(ecLen: number): Poly {
  let a = new Poly([1], 0);
  for (let i = 0; i < ecLen; i += 1) {
    a = a.multiply(new Poly([1, gexp(i)], 0));
  }
  return a;
}

function getRsBlocks(typeNum: number): Array<{ total: number; data: number }> {
  const row = RS_BLOCK_TABLE[typeNum - 1];
  const out: Array<{ total: number; data: number }> = [];
  for (let i = 0; i < row.length; i += 3) {
    for (let j = 0; j < row[i]; j += 1) {
      out.push({ total: row[i + 1], data: row[i + 2] });
    }
  }
  return out;
}

function bchDigit(data: number): number {
  let d = 0;
  let v = data;
  while (v !== 0) {
    d += 1;
    v >>>= 1;
  }
  return d;
}

const G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | 1;
const G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | 1;
const G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

function bchTypeInfo(data: number): number {
  let d = data << 10;
  while (bchDigit(d) - bchDigit(G15) >= 0) {
    d ^= G15 << (bchDigit(d) - bchDigit(G15));
  }
  return ((data << 10) | d) ^ G15_MASK;
}

function bchTypeNum(data: number): number {
  let d = data << 12;
  while (bchDigit(d) - bchDigit(G18) >= 0) {
    d ^= G18 << (bchDigit(d) - bchDigit(G18));
  }
  return (data << 12) | d;
}

function maskFn(pat: number, i: number, j: number): boolean {
  switch (pat) {
    case 0: return (i + j) % 2 === 0;
    case 1: return i % 2 === 0;
    case 2: return j % 3 === 0;
    case 3: return (i + j) % 3 === 0;
    case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
    case 5: return ((i * j) % 2) + ((i * j) % 3) === 0;
    case 6: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
    default: return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0;
  }
}

function utf8Bytes(str: string): number[] {
  return Array.from(new TextEncoder().encode(str));
}

function buildMatrix(text: string): boolean[][] {
  const bytes = utf8Bytes(text);
  let typeNum = 1;
  for (; typeNum < 40; typeNum += 1) {
    const blocks = getRsBlocks(typeNum);
    const totalData = blocks.reduce((acc, b) => acc + b.data, 0);
    const lenBits = typeNum < 10 ? 8 : 16;
    if (4 + lenBits + bytes.length * 8 <= totalData * 8) break;
  }

  const blocks = getRsBlocks(typeNum);
  const totalData = blocks.reduce((acc, b) => acc + b.data, 0);
  const lenBits = typeNum < 10 ? 8 : 16;

  const bits: number[] = [];
  let bitLen = 0;
  const putBit = (bit: boolean) => {
    const idx = Math.floor(bitLen / 8);
    if (bits.length <= idx) bits.push(0);
    if (bit) bits[idx] |= 0x80 >>> (bitLen % 8);
    bitLen += 1;
  };
  const put = (num: number, len: number) => {
    for (let i = 0; i < len; i += 1) putBit(((num >>> (len - i - 1)) & 1) === 1);
  };

  put(4, 4);
  put(bytes.length, lenBits);
  for (const b of bytes) put(b, 8);
  if (bitLen + 4 <= totalData * 8) put(0, 4);
  while (bitLen % 8 !== 0) putBit(false);
  while (bitLen < totalData * 8) {
    put(0xec, 8);
    if (bitLen < totalData * 8) put(0x11, 8);
  }

  let offset = 0;
  let maxDc = 0;
  let maxEc = 0;
  const dcData: number[][] = [];
  const ecData: number[][] = [];

  for (const blk of blocks) {
    const dc = blk.data;
    const ec = blk.total - dc;
    maxDc = Math.max(maxDc, dc);
    maxEc = Math.max(maxEc, ec);
    const dArr = new Array<number>(dc);
    for (let i = 0; i < dc; i += 1) dArr[i] = 0xff & bits[i + offset];
    offset += dc;
    dcData.push(dArr);

    const rsPoly = getEcPoly(ec);
    const modPoly = new Poly(dArr, rsPoly.len() - 1).mod(rsPoly);
    const eArr = new Array<number>(rsPoly.len() - 1);
    for (let i = 0; i < eArr.length; i += 1) {
      const mIdx = i + modPoly.len() - eArr.length;
      eArr[i] = mIdx >= 0 ? modPoly.get(mIdx) : 0;
    }
    ecData.push(eArr);
  }

  const codeword: number[] = [];
  for (let i = 0; i < maxDc; i += 1) {
    for (let r = 0; r < blocks.length; r += 1) {
      if (i < dcData[r].length) codeword.push(dcData[r][i]);
    }
  }
  for (let i = 0; i < maxEc; i += 1) {
    for (let r = 0; r < blocks.length; r += 1) {
      if (i < ecData[r].length) codeword.push(ecData[r][i]);
    }
  }

  const count = typeNum * 4 + 17;
  const makeModules = (test: boolean, pat: number): boolean[][] => {
    const m: Array<Array<boolean | null>> = Array.from({ length: count }, () =>
      new Array<boolean | null>(count).fill(null)
    );
    const probe = (row: number, col: number) => {
      for (let r = -1; r <= 7; r += 1) {
        if (row + r < 0 || row + r >= count) continue;
        for (let c = -1; c <= 7; c += 1) {
          if (col + c < 0 || col + c >= count) continue;
          m[row + r][col + c] =
            (0 <= r && r <= 6 && (c === 0 || c === 6)) ||
            (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
            (2 <= r && r <= 4 && 2 <= c && c <= 4);
        }
      }
    };
    probe(0, 0);
    probe(count - 7, 0);
    probe(0, count - 7);

    const pos = PATTERN_POS[typeNum - 1] || [];
    for (const row of pos) {
      for (const col of pos) {
        if (m[row][col] !== null) continue;
        for (let r = -2; r <= 2; r += 1) {
          for (let c = -2; c <= 2; c += 1) {
            m[row + r][col + c] = r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
          }
        }
      }
    }

    for (let i = 8; i < count - 8; i += 1) {
      if (m[i][6] === null) m[i][6] = i % 2 === 0;
      if (m[6][i] === null) m[6][i] = i % 2 === 0;
    }

    const tBits = bchTypeInfo((0 << 3) | pat); // EC Level M = 0
    for (let i = 0; i < 15; i += 1) {
      const val = !test && ((tBits >> i) & 1) === 1;
      if (i < 6) m[i][8] = val;
      else if (i < 8) m[i + 1][8] = val;
      else m[count - 15 + i][8] = val;
      if (i < 8) m[8][count - i - 1] = val;
      else if (i < 9) m[8][15 - i] = val;
      else m[8][15 - i - 1] = val;
    }
    m[count - 8][8] = !test;

    if (typeNum >= 7) {
      const nBits = bchTypeNum(typeNum);
      for (let i = 0; i < 18; i += 1) {
        const val = !test && ((nBits >> i) & 1) === 1;
        m[Math.floor(i / 3)][(i % 3) + count - 11] = val;
        m[(i % 3) + count - 11][Math.floor(i / 3)] = val;
      }
    }

    let inc = -1;
    let row = count - 1;
    let bIdx = 7;
    let byteIdx = 0;
    for (let col = count - 1; col > 0; col -= 2) {
      if (col === 6) col -= 1;
      while (true) {
        for (let c = 0; c < 2; c += 1) {
          if (m[row][col - c] === null) {
            let dark = byteIdx < codeword.length ? ((codeword[byteIdx] >>> bIdx) & 1) === 1 : false;
            if (maskFn(pat, row, col - c)) dark = !dark;
            m[row][col - c] = dark;
            bIdx -= 1;
            if (bIdx === -1) {
              byteIdx += 1;
              bIdx = 7;
            }
          }
        }
        row += inc;
        if (row < 0 || row >= count) {
          row -= inc;
          inc = -inc;
          break;
        }
      }
    }
    return m.map((r) => r.map((v) => Boolean(v)));
  };

  let bestPat = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let p = 0; p < 8; p += 1) {
    const testMat = makeModules(true, p);
    let score = 0;
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        let same = 0;
        const dark = testMat[r][c];
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            if ((dr === 0 && dc === 0) || r + dr < 0 || r + dr >= count || c + dc < 0 || c + dc >= count) continue;
            if (testMat[r + dr][c + dc] === dark) same += 1;
          }
        }
        if (same > 5) score += 3 + same - 5;
      }
    }
    for (let r = 0; r < count - 1; r += 1) {
      for (let c = 0; c < count - 1; c += 1) {
        const s =
          Number(testMat[r][c]) +
          Number(testMat[r + 1][c]) +
          Number(testMat[r][c + 1]) +
          Number(testMat[r + 1][c + 1]);
        if (s === 0 || s === 4) score += 3;
      }
    }
    let darkCount = 0;
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) if (testMat[r][c]) darkCount += 1;
    }
    score += (Math.abs((100 * darkCount) / count / count - 50) / 5) * 10;
    if (score < bestScore) {
      bestScore = score;
      bestPat = p;
    }
  }

  return makeModules(false, bestPat);
}

export function generateQrMatrix(data: string): boolean[][] {
  return buildMatrix(data);
}

export function generateQrSvg(data: string): string {
  const mat = buildMatrix(data);
  const cell = 5;
  const size = mat.length * cell;
  const rect = `l${cell},0 0,${cell} -${cell},0 0,-${cell}z `;
  let d = '';
  for (let r = 0; r < mat.length; r += 1) {
    for (let c = 0; c < mat.length; c += 1) {
      if (mat[r][c]) {
        d += `M${c * cell},${r * cell}${rect}`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>`;
}
