/* Copyright 2017 Mozilla Foundation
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

import { createIdFactory, XRefMock } from "./test_utils.js";
import { Dict, Name } from "../../src/core/primitives.js";
import { FormatError, OPS } from "../../src/shared/util.js";
import { Stream, StringStream } from "../../src/core/stream.js";
import { ImageSizeLimit } from "../../src/core/core_utils.js";
import { OperatorList } from "../../src/core/operator_list.js";
import { PartialEvaluator } from "../../src/core/evaluator.js";
import { WorkerTask } from "../../src/core/worker.js";

describe("evaluator", function () {
  function HandlerMock() {
    this.inputs = [];
  }
  HandlerMock.prototype = {
    send(name, data) {
      this.inputs.push({ name, data });
    },
  };
  function ResourcesMock() {}
  ResourcesMock.prototype = {
    get(name) {
      return this[name];
    },
  };

  async function runOperatorListCheck(evaluator, stream, resources) {
    const operatorList = new OperatorList();
    const task = new WorkerTask("OperatorListCheck");
    await evaluator.getOperatorList({
      stream,
      task,
      resources,
      operatorList,
    });
    return operatorList;
  }

  let partialEvaluator;

  beforeAll(function () {
    partialEvaluator = new PartialEvaluator({
      xref: new XRefMock(),
      handler: new HandlerMock(),
      pageIndex: 0,
      idFactory: createIdFactory(/* pageIndex = */ 0),
    });
  });

  afterAll(function () {
    partialEvaluator = null;
  });

  describe("splitCombinedOperations", function () {
    it("should reject unknown operations", async function () {
      const stream = new StringStream("fTT");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(1);
      expect(result.fnArray[0]).toEqual(OPS.fill);
      expect(result.argsArray[0]).toEqual(null);
    });

    it("should handle one operation", async function () {
      const stream = new StringStream("Q");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(1);
      expect(result.fnArray[0]).toEqual(OPS.restore);
    });

    it("should handle two glued operations", async function () {
      const imgDict = new Dict();
      imgDict.set("Subtype", Name.get("Image"));
      imgDict.set("Width", 1);
      imgDict.set("Height", 1);

      const imgStream = new Stream([0]);
      imgStream.dict = imgDict;

      const xObject = new Dict();
      xObject.set("Res1", imgStream);

      const resources = new ResourcesMock();
      resources.XObject = xObject;

      const stream = new StringStream("/Res1 DoQ");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        resources
      );
      expect(result.fnArray.length).toEqual(3);
      expect(result.fnArray[0]).toEqual(OPS.dependency);
      expect(result.fnArray[1]).toEqual(OPS.paintImageXObject);
      expect(result.fnArray[2]).toEqual(OPS.restore);
      expect(result.argsArray.length).toEqual(3);
      expect(result.argsArray[0]).toEqual(["img_p0_1"]);
      expect(result.argsArray[1]).toEqual(["img_p0_1", 1, 1]);
      expect(result.argsArray[2]).toEqual(null);
    });

    it("should handle three glued operations", async function () {
      const stream = new StringStream("fff");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(3);
      expect(result.fnArray[0]).toEqual(OPS.fill);
      expect(result.fnArray[1]).toEqual(OPS.fill);
      expect(result.fnArray[2]).toEqual(OPS.fill);
    });

    it("should handle three glued operations #2", async function () {
      const resources = new ResourcesMock();
      resources.Res1 = {};
      const stream = new StringStream("B*Bf*");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        resources
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(3);
      expect(result.fnArray[0]).toEqual(OPS.eoFillStroke);
      expect(result.fnArray[1]).toEqual(OPS.fillStroke);
      expect(result.fnArray[2]).toEqual(OPS.eoFill);
    });

    it("should handle glued operations and operands", async function () {
      const stream = new StringStream("f5 Ts");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(2);
      expect(result.fnArray[0]).toEqual(OPS.fill);
      expect(result.fnArray[1]).toEqual(OPS.setTextRise);
      expect(result.argsArray.length).toEqual(2);
      expect(result.argsArray[1].length).toEqual(1);
      expect(result.argsArray[1][0]).toEqual(5);
    });

    it("should handle glued operations and literals", async function () {
      const stream = new StringStream("trueifalserinulln");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(3);
      expect(result.fnArray[0]).toEqual(OPS.setFlatness);
      expect(result.fnArray[1]).toEqual(OPS.setRenderingIntent);
      expect(result.fnArray[2]).toEqual(OPS.endPath);
      expect(result.argsArray.length).toEqual(3);
      expect(result.argsArray[0].length).toEqual(1);
      expect(result.argsArray[0][0]).toEqual(true);
      expect(result.argsArray[1].length).toEqual(1);
      expect(result.argsArray[1][0]).toEqual(false);
      expect(result.argsArray[2]).toEqual(null);
    });
  });

  describe("validateNumberOfArgs", function () {
    it("should execute if correct number of arguments", async function () {
      const stream = new StringStream("5 1 d0");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(result.argsArray[0][0]).toEqual(5);
      expect(result.argsArray[0][1]).toEqual(1);
      expect(result.fnArray[0]).toEqual(OPS.setCharWidth);
    });

    it("should execute if too many arguments", async function () {
      const stream = new StringStream("5 1 4 d0");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(result.argsArray[0][0]).toEqual(1);
      expect(result.argsArray[0][1]).toEqual(4);
      expect(result.fnArray[0]).toEqual(OPS.setCharWidth);
    });

    it("should execute if nested commands", async function () {
      const gState = new Dict();
      gState.set("LW", 2);
      gState.set("CA", 0.5);

      const extGState = new Dict();
      extGState.set("GS2", gState);

      const resources = new ResourcesMock();
      resources.ExtGState = extGState;

      const stream = new StringStream("/F2 /GS2 gs 5.711 Tf");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        resources
      );
      expect(result.fnArray.length).toEqual(3);
      expect(result.fnArray[0]).toEqual(OPS.setGState);
      expect(result.fnArray[1]).toEqual(OPS.dependency);
      expect(result.fnArray[2]).toEqual(OPS.setFont);
      expect(result.argsArray.length).toEqual(3);
      expect(result.argsArray[0]).toEqual([
        [
          ["LW", 2],
          ["CA", 0.5],
        ],
      ]);
      expect(result.argsArray[1]).toEqual(["g_font_error"]);
      expect(result.argsArray[2]).toEqual(["g_font_error", 5.711]);
    });

    it("should skip if too few arguments", async function () {
      const stream = new StringStream("5 d0");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(result.argsArray).toEqual([]);
      expect(result.fnArray).toEqual([]);
    });

    it(
      "should error if (many) path operators have too few arguments " +
        "(bug 1443140)",
      async function () {
        const NUM_INVALID_OPS = 25;

        // Non-path operators, should be ignored.
        const invalidMoveText = "10 Td\n".repeat(NUM_INVALID_OPS);
        const moveTextStream = new StringStream(invalidMoveText);
        const result = await runOperatorListCheck(
          partialEvaluator,
          moveTextStream,
          new ResourcesMock()
        );
        expect(result.argsArray).toEqual([]);
        expect(result.fnArray).toEqual([]);

        // Path operators, should throw error.
        const invalidLineTo = "20 l\n".repeat(NUM_INVALID_OPS);
        const lineToStream = new StringStream(invalidLineTo);

        try {
          await runOperatorListCheck(
            partialEvaluator,
            lineToStream,
            new ResourcesMock()
          );

          // Shouldn't get here.
          expect(false).toEqual(true);
        } catch (reason) {
          expect(reason instanceof FormatError).toEqual(true);
          expect(reason.message).toEqual(
            "Invalid command l: expected 2 args, but received 1 args."
          );
        }
      }
    );

    it("should close opened saves", async function () {
      const stream = new StringStream("qq");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        new ResourcesMock()
      );
      expect(!!result.fnArray && !!result.argsArray).toEqual(true);
      expect(result.fnArray.length).toEqual(4);
      expect(result.fnArray[0]).toEqual(OPS.save);
      expect(result.fnArray[1]).toEqual(OPS.save);
      expect(result.fnArray[2]).toEqual(OPS.restore);
      expect(result.fnArray[3]).toEqual(OPS.restore);
    });

    it("should error on paintXObject if name is missing", async function () {
      const stream = new StringStream("/ Do");

      try {
        await runOperatorListCheck(
          partialEvaluator,
          stream,
          new ResourcesMock()
        );

        // Shouldn't get here.
        expect(false).toEqual(true);
      } catch (reason) {
        expect(reason instanceof FormatError).toEqual(true);
        expect(reason.message).toEqual("XObject should be a stream");
      }
    });

    it("should skip paintXObject if subtype is PS", async function () {
      const xobjStreamDict = new Dict();
      xobjStreamDict.set("Subtype", Name.get("PS"));
      const xobjStream = new Stream([], 0, 0, xobjStreamDict);

      const xobjs = new Dict();
      xobjs.set("Res1", xobjStream);

      const resources = new Dict();
      resources.set("XObject", xobjs);

      const stream = new StringStream("/Res1 Do");
      const result = await runOperatorListCheck(
        partialEvaluator,
        stream,
        resources
      );
      expect(result.argsArray).toEqual([]);
      expect(result.fnArray).toEqual([]);
    });
  });

  describe("thread control", function () {
    it("should abort operator list parsing", async function () {
      const stream = new StringStream("qqQQ");
      const resources = new ResourcesMock();
      const result = new OperatorList();
      const task = new WorkerTask("OperatorListAbort");
      task.terminate();

      try {
        await partialEvaluator.getOperatorList({
          stream,
          task,
          resources,
          operatorList: result,
        });

        // Shouldn't get here.
        expect(false).toEqual(true);
      } catch {
        expect(!!result.fnArray && !!result.argsArray).toEqual(true);
        expect(result.fnArray.length).toEqual(0);
      }
    });

    it("should abort text content parsing", async function () {
      const resources = new ResourcesMock();
      const stream = new StringStream("qqQQ");
      const task = new WorkerTask("TextContentAbort");
      task.terminate();

      try {
        await partialEvaluator.getTextContent({
          stream,
          task,
          resources,
        });

        // Shouldn't get here.
        expect(false).toEqual(true);
      } catch {
        expect(true).toEqual(true);
      }
    });
  });

  describe("operator list", function () {
    class StreamSinkMock {
      enqueue() {}
    }

    it("should get correct total length after flushing", function () {
      const operatorList = new OperatorList(null, new StreamSinkMock());
      operatorList.addOp(OPS.save, null);
      operatorList.addOp(OPS.restore, null);

      expect(operatorList.totalLength).toEqual(2);
      expect(operatorList.length).toEqual(2);

      operatorList.flush();

      expect(operatorList.totalLength).toEqual(2);
      expect(operatorList.length).toEqual(0);
    });
  });

  describe("image size limits", function () {
    const maxImageSize = 128;

    const typedArrayNames = [
      "Uint8Array",
      "Uint8ClampedArray",
      "Uint16Array",
      "Uint32Array",
      "Int8Array",
      "Int16Array",
      "Int32Array",
      "Float32Array",
      "Float64Array",
    ];

    afterEach(function () {
      ImageSizeLimit.setOptions({});
    });

    function u16(value) {
      return [(value >>> 8) & 0xff, value & 0xff];
    }

    function u32(value) {
      return [...u16(value >>> 16), ...u16(value)];
    }

    function inlineImage(dictionary, data) {
      const encoder = new TextEncoder();
      return new Uint8Array([
        ...encoder.encode(`BI\n${dictionary}\nID\n`),
        ...data,
        ...encoder.encode("\nEI\n"),
      ]);
    }

    function jbig2Segment(type, data) {
      return [...u32(1), type, 0x00, 0x01, ...u32(data.length), ...data];
    }

    function jbig2PageInformation(width, height) {
      return jbig2Segment(48, [
        ...u32(width),
        ...u32(height),
        ...u32(0),
        ...u32(0),
        0x00,
        0x00,
        0x00,
      ]);
    }

    function jbig2MmrRegion(width, height) {
      return jbig2Segment(38, [
        ...u32(width),
        ...u32(height),
        ...u32(0),
        ...u32(0),
        0x00,
        0x01,
      ]);
    }

    function jpegFrame(width, height) {
      // A baseline frame header without any scan data.
      return [
        0xff,
        0xd8,
        0xff,
        0xc0,
        ...u16(11),
        8,
        ...u16(height),
        ...u16(width),
        1,
        1,
        0x11,
        0,
        0xff,
        0xd9,
      ];
    }

    function jpxCodestream(width, height) {
      // SOC, SIZ, COD, QCD, SOT, SOD and EOC markers, with an empty tile.
      return [
        0xff,
        0x4f,
        0xff,
        0x51,
        ...u16(41),
        ...u16(0),
        ...u32(width),
        ...u32(height),
        ...u32(0),
        ...u32(0),
        ...u32(width),
        ...u32(height),
        ...u32(0),
        ...u32(0),
        ...u16(1),
        7,
        1,
        1,
        0xff,
        0x52,
        ...u16(12),
        0x00,
        0x00,
        ...u16(1),
        0x00,
        0x00,
        4,
        4,
        0x00,
        0x01,
        0xff,
        0x5c,
        0x00,
        0x04,
        0x40,
        8,
        0xff,
        0x90,
        ...u16(10),
        ...u16(0),
        ...u32(0),
        0x00,
        0x01,
        0xff,
        0x93,
        0x00,
        0xff,
        0xd9,
      ];
    }

    async function getLargestAllocation(bytes, imageSizeLimit) {
      const sizes = [];
      const originals = new Map();
      for (const name of typedArrayNames) {
        const Original = globalThis[name];
        originals.set(name, Original);

        const Wrapped = function (...args) {
          const requested =
            typeof args[0] === "number"
              ? args[0] * Original.BYTES_PER_ELEMENT
              : 0;
          sizes.push(requested);
          const array = new Original(...args);
          sizes.push(array.byteLength);
          return array;
        };
        Wrapped.prototype = Original.prototype;
        Wrapped.BYTES_PER_ELEMENT = Original.BYTES_PER_ELEMENT;
        Wrapped.from = Original.from.bind(Original);
        Wrapped.of = Original.of.bind(Original);
        globalThis[name] = Wrapped;
      }

      try {
        const evaluator = new PartialEvaluator({
          xref: new XRefMock(),
          handler: new HandlerMock(),
          pageIndex: 0,
          idFactory: createIdFactory(/* pageIndex = */ 0),
          options: {
            maxImageSize: imageSizeLimit,
            ignoreErrors: false,
            isEvalSupported: false,
            isOffscreenCanvasSupported: false,
            isImageDecoderSupported: false,
            canvasMaxAreaInBytes: -1,
          },
        });
        const operatorList = new OperatorList();
        const task = new WorkerTask("ImageSizeLimitCheck");
        try {
          await evaluator.getOperatorList({
            stream: new Stream(bytes),
            task,
            resources: Dict.empty,
            operatorList,
          });
        } catch {
          // Rejecting the image is expected; only allocations matter here.
        }
        task.finish();

        return {
          largestAllocation: sizes.reduce((a, b) => Math.max(a, b), 0),
          operatorList,
        };
      } finally {
        for (const [name, Original] of originals) {
          globalThis[name] = Original;
        }
      }
    }

    it("paints an image within the limit", async function () {
      const bytes = inlineImage("/W 1\n/H 1\n/BPC 8\n/CS /DeviceGray", [0]);
      const { largestAllocation, operatorList } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(operatorList.fnArray).toContain(OPS.paintInlineImageXObject);
      expect(largestAllocation).toBeLessThan(maxImageSize * 64);
    });

    it("checks the JBIG2 page information size", async function () {
      const height = 4000000;
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 1\n/CS /DeviceGray\n/F /JBIG2Decode",
        jbig2PageInformation(8, height)
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(height);
    });

    it("checks the JBIG2 page information size without maxImageSize", async function () {
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 1\n/CS /DeviceGray\n/F /JBIG2Decode",
        jbig2PageInformation(0x7ffffff0, 0x7ffffff0)
      );
      const { largestAllocation } = await getLargestAllocation(bytes, -1);

      expect(largestAllocation).toBeLessThan(2 ** 20);
    });

    it("checks the JBIG2 region size", async function () {
      const width = 1000000;
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 1\n/CS /DeviceGray\n/F /JBIG2Decode",
        jbig2MmrRegion(width, 1)
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(width);
    });

    it("checks the JPEG frame size", async function () {
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 8\n/CS /DeviceGray\n/F /DCTDecode",
        jpegFrame(1024, 1024)
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(1024 * 1024);
    });

    it("checks the JPEG 2000 image size", async function () {
      const bytes = inlineImage(
        "/W 1\n/H 1\n/F /JPXDecode",
        jpxCodestream(1024, 1024)
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(1024 * 1024);
    });

    it("checks the CCITTFax Columns size", async function () {
      const columns = 1000000;
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 1\n/IM true\n/F /CCITTFaxDecode\n" +
          `/DP << /Columns ${columns} /K -1 >>`,
        [0]
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(columns);
    });

    it("checks the predictor Columns size", async function () {
      const columns = 2000000;
      const bytes = inlineImage(
        "/W 1\n/H 1\n/BPC 8\n/CS /DeviceGray\n/F /FlateDecode\n" +
          `/DP << /Predictor 2 /Columns ${columns} >>`,
        [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]
      );
      const { largestAllocation } = await getLargestAllocation(
        bytes,
        maxImageSize
      );

      expect(largestAllocation).toBeLessThan(columns);
    });
  });
});
