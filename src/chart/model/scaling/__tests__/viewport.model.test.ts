/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { calcLogValue, calcSymlogValue, symlogValueToPrice } from '../viewport.model';

const ROUND_TRIP_PRECISION = 9;

describe('symmetric logarithmic conversion', () => {
	it('maps zero price to zero unit and back', () => {
		expect(calcSymlogValue(0)).toBe(0);
		expect(symlogValueToPrice(0)).toBe(0);
	});

	it.each([
		150000, 150.25, 1.01, 1, 0.5, 0.25, 0.125, 0.0001, 0.00000123, -0.00000123, -0.5, -1, -2, -4, -8, -150.25,
	])('restores price %p after converting it to units and back', price => {
		expect(symlogValueToPrice(calcSymlogValue(price))).toBeCloseTo(price, ROUND_TRIP_PRECISION);
	});

	it('keeps the order of prices on the whole number line', () => {
		const prices = [-150.25, -8, -1, -0.5, -0.0001, 0, 0.0001, 0.125, 0.25, 0.5, 1, 1.01, 150.25];
		const units = prices.map(price => calcSymlogValue(price));
		const sortedUnits = [...units].sort((a, b) => a - b);
		expect(units).toEqual(sortedUnits);
		expect(new Set(units).size).toBe(prices.length);
	});

	it('mirrors negative prices through zero', () => {
		expect(calcSymlogValue(-42)).toBe(-calcSymlogValue(42));
	});

	it('spaces regular prices the same way as a log2 axis', () => {
		const symlogDistance = calcSymlogValue(200) - calcSymlogValue(100);
		const logDistance = calcLogValue(200) - calcLogValue(100);
		expect(symlogDistance).toBeCloseTo(logDistance, 3);
	});

	it.each([1, 0.01, 0.00000001])('restores prices with linear threshold %p', linearThreshold => {
		[150.25, 0.5, 0.00000123, -0.00000123, -8].forEach(price => {
			const unit = calcSymlogValue(price, linearThreshold);
			expect(symlogValueToPrice(unit, linearThreshold)).toBeCloseTo(price, ROUND_TRIP_PRECISION);
		});
	});

	it('keeps prices above a smaller threshold closer to a log2 axis', () => {
		const logDistance = calcLogValue(0.002) - calcLogValue(0.001);
		const coarseDistance = calcSymlogValue(0.002, 0.01) - calcSymlogValue(0.001, 0.01);
		const fineDistance = calcSymlogValue(0.002, 0.00000001) - calcSymlogValue(0.001, 0.00000001);
		expect(Math.abs(fineDistance - logDistance)).toBeLessThan(Math.abs(coarseDistance - logDistance));
	});
});
