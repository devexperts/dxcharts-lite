/*
 * Copyright (C) 2019 - 2024 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { PriceIncrementsUtils, precisionsToMinIncrement } from '../price-increments.utils';

describe('PriceIncrementsUtils', () => {
	describe('autoDetectIncrementOfValueRange', () => {
		it('should return increment=0.01 for range=0', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(0);
			expect(result).toBeCloseTo(0.01, 10);
		});
		it('should return increment=10 for range=6300.02931', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(6300.02931);
			expect(result).toBeCloseTo(10, 10);
		});
		it('should return increment=1 for range=124.14', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(124.14);
			expect(result).toBeCloseTo(1, 10);
		});
		it('should return increment=0.01 for range=5', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(5);
			expect(result).toBeCloseTo(0.01, 10);
		});
		it('should return increment=0.001 for range=0.5', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(0.5);
			expect(result).toBeCloseTo(0.001, 10);
		});
		it('should return increment=0.00001 for range=0.0018', () => {
			const result = PriceIncrementsUtils.autoDetectIncrementOfValueRange(0.0018);
			expect(result).toBeCloseTo(0.00001, 10);
		});
	});
});

describe('precisionsToMinIncrement', () => {
	it('returns the increment of a single precision', () => {
		expect(precisionsToMinIncrement([2])).toBeCloseTo(0.01, 10);
		expect(precisionsToMinIncrement([8])).toBeCloseTo(0.00000001, 10);
		expect(precisionsToMinIncrement([0])).toBe(1);
	});

	it('picks the smallest increment among price ranges and ignores range bounds', () => {
		// precision 4 below price 1, precision 2 below price 100, precision 0 above
		expect(precisionsToMinIncrement([4, 1, 2, 100, 0])).toBeCloseTo(0.0001, 10);
	});

	it('falls back to the default increment for empty precisions', () => {
		expect(precisionsToMinIncrement([])).toBe(PriceIncrementsUtils.DEFAULT_INCREMENT);
	});
});
