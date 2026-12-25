/* Copyright 2026 Mozilla Foundation
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { Jbig2Error, Jbig2Image } from "../../src/core/jbig2.js";
import { Dict } from "../../src/core/primitives.js";
import { Jbig2Stream } from "../../src/core/jbig2_stream.js";
import { Stream } from "../../src/core/stream.js";

function u16(value) {
  return [(value >>> 8) & 0xff, value & 0xff];
}

function u32(value) {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function concat(...chunks) {
  return Uint8Array.from(chunks.flatMap(chunk => [...chunk]));
}

function segment(number, type, referredTo, body) {
  const header = [
    ...u32(number),
    type,
    referredTo.length << 5,
    ...referredTo,
    0, // page association
    ...u32(body.length),
  ];
  return concat(header, body);
}

function pageInformation(width, height) {
  const body = [...u32(width), ...u32(height), ...u32(0), ...u32(0), 0, 0, 0];
  return segment(0, 48, [], body);
}

// Eight zero-width symbols of height one, coded with the standard Huffman
// tables B.4 (height delta 1 = "0"), B.2 (width delta 0 = "0", OOB = "111111")
// and B.1 (export runs 0..15 = "0" followed by four bits).
function huffmanSymbolDictionary(number) {
  const symbols = ["0", "00000000", "111111", "0", "0000"].join("");
  const exportRuns = ["0", "0000", "0", "1000"].join("");
  const bytes = [];
  for (const chunk of [symbols, exportRuns]) {
    const padded = chunk.padEnd(Math.ceil(chunk.length / 8) * 8, "0");
    for (let i = 0; i < padded.length; i += 8) {
      bytes.push(parseInt(padded.slice(i, i + 8), 2));
    }
  }
  return segment(number, 0, [], [...u16(1), ...u32(8), ...u32(8), ...bytes]);
}

// Arithmetically coded symbol dictionary (template 1) without any coded data,
// hence every decoded value comes from the decoder's 0xFF fill bytes.
function arithmeticSymbolDictionary(number, referredTo, exported, newSymbols) {
  const body = [...u16(1 << 10), 0, 0, ...u32(exported), ...u32(newSymbols)];
  return segment(number, 0, referredTo, body);
}

function textRegion(number, referredTo, width, height, instances) {
  const body = [
    ...u32(width),
    ...u32(height),
    ...u32(0),
    ...u32(0),
    0,
    ...u16(0),
    ...u32(instances),
  ];
  return segment(number, 6, referredTo, body);
}

function decode(data) {
  return new Jbig2Image().parseChunks([{ data, start: 0, end: data.length }]);
}

describe("jbig2", function () {
  it("decodes a Huffman coded symbol dictionary", function () {
    const data = concat(pageInformation(8, 8), huffmanSymbolDictionary(1));
    expect(decode(data).length).toEqual(8);
  });

  it("rejects a non-positive export run length", function () {
    expect(() => decode(arithmeticSymbolDictionary(1, [], 1, 1))).toThrow(
      jasmine.any(Jbig2Error)
    );
  });

  it("rejects a non-positive export run length for referred symbols", function () {
    const data = concat(
      huffmanSymbolDictionary(1),
      arithmeticSymbolDictionary(2, [1], 0, 0)
    );
    expect(() => decode(data)).toThrow(jasmine.any(Jbig2Error));
  });

  it("rejects a non-positive export run length in JBIG2Globals", function () {
    const params = new Dict();
    params.set(
      "JBIG2Globals",
      new Stream(arithmeticSymbolDictionary(1, [], 1, 1))
    );
    const image = segment(2, 51, [], []);
    const stream = new Jbig2Stream(new Stream(image), image.length, params);

    expect(() => stream.getBytes()).toThrow(jasmine.any(Jbig2Error));
  });

  it("rejects a symbol dictionary declaring more symbols than it codes", function () {
    const data = arithmeticSymbolDictionary(1, [], 0xffffffff, 0xffffffff);
    expect(() => decode(data)).toThrow(jasmine.any(Jbig2Error));
  });

  it("stops a text region whose coded data ends before its last symbol", function () {
    const data = concat(
      pageInformation(64, 64),
      huffmanSymbolDictionary(1),
      textRegion(2, [1], 64, 64, 4096)
    );
    expect(() => decode(data)).toThrow(jasmine.any(Jbig2Error));
  });

  it("rejects a text region with more symbol instances than pixels", function () {
    const data = concat(
      pageInformation(64, 64),
      huffmanSymbolDictionary(1),
      textRegion(2, [1], 64, 64, 0xffffffff)
    );
    expect(() => decode(data)).toThrow(jasmine.any(Jbig2Error));
  });

  it("rejects oversized pages and regions", function () {
    expect(() => decode(pageInformation(0xffff, 0xfffff))).toThrow(
      jasmine.any(Jbig2Error)
    );
    const data = concat(
      pageInformation(1, 1),
      huffmanSymbolDictionary(1),
      textRegion(2, [1], 1, 2 ** 30, 1)
    );
    expect(() => decode(data)).toThrow(jasmine.any(Jbig2Error));
  });
});
