/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { HitTestCanvasModel } from '../hit-test-canvas.model';

class TestHitTestCanvasModel extends HitTestCanvasModel {
	public readPixel(x: number, y: number): Uint8ClampedArray {
		return this.getPixel(x, y);
	}
}

const createModel = (getImageData: jest.Mock): TestHitTestCanvasModel => {
	// skip the constructor: it needs a real canvas and the whole chart infrastructure
	const model: TestHitTestCanvasModel = Object.create(TestHitTestCanvasModel.prototype);
	Object.assign(model, {
		context: { getImageData },
		curImgData: new Uint8ClampedArray(4),
		prevAnimationFrameId: -1,
		prevPixelX: NaN,
		prevPixelY: NaN,
	});
	return model;
};

describe('HitTestCanvasModel.getPixel', () => {
	it('reads the canvas again when the point changes within the same animation frame', () => {
		const getImageData = jest.fn((x: number) => ({ data: new Uint8ClampedArray([x, 0, 0, 255]) }));
		const model = createModel(getImageData);

		const first = model.readPixel(10, 20);
		const second = model.readPixel(60, 20);

		expect(getImageData).toHaveBeenCalledTimes(2);
		expect(first[0]).not.toBe(second[0]);
	});

	it('reuses the cached pixel for the same point within the same animation frame', () => {
		const getImageData = jest.fn(() => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }));
		const model = createModel(getImageData);

		model.readPixel(10, 20);
		model.readPixel(10, 20);

		expect(getImageData).toHaveBeenCalledTimes(1);
	});
});
