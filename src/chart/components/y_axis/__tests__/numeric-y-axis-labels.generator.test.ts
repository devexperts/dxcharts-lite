/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { getDefaultConfig } from '../../../chart.config';
import { Bounds } from '../../../model/bounds.model';
import { ViewportModel, calcSymlogValue } from '../../../model/scaling/viewport.model';
import { NumericYAxisLabelsGenerator } from '../numeric-y-axis-labels.generator';

class TestViewportModel extends ViewportModel {
	getBounds(): Bounds {
		return {
			x: 0,
			y: 0,
			pageX: 0,
			pageY: 0,
			width: 100,
			height: 100,
		};
	}
}

describe('NumericYAxisLabelsGenerator', () => {
	it('regenerates labels when the cache is empty', () => {
		const viewport = new TestViewportModel();
		viewport.yStart = 100;
		viewport.yEnd = 110;
		const generator = new NumericYAxisLabelsGenerator(
			1,
			() => undefined,
			viewport,
			value => value.toFixed(2),
			undefined,
			undefined,
			getDefaultConfig().components.yAxis,
		);

		generator.labelsCache.invalidate();

		expect(generator.getLargestLabel()).toBe('100.00');
		expect(generator.labelsCache.getLastCachedValue()).not.toBeUndefined();
	});

	// labels generator may start one step outside the viewport, so only visible labels are checked
	const generateVisibleLogarithmicPrices = (minPrice: number, maxPrice: number): number[] => {
		const viewport = new TestViewportModel();
		viewport.yStart = calcSymlogValue(minPrice);
		viewport.yEnd = calcSymlogValue(maxPrice);
		const generator = new NumericYAxisLabelsGenerator(
			null,
			() => undefined,
			viewport,
			value => value.toFixed(4),
			() => 'logarithmic',
			undefined,
			getDefaultConfig().components.yAxis,
		);
		return generator
			.generateNumericLabels()
			.filter(label => label.value >= viewport.yStart && label.value <= viewport.yEnd)
			.map(label => Number(label.text.replace('\u2212', '-')));
	};

	it('shows prices below one as they are on the logarithmic axis', () => {
		const minPrice = 0.125;
		const maxPrice = 1.01;

		const prices = generateVisibleLogarithmicPrices(minPrice, maxPrice);

		expect(prices.length).toBeGreaterThan(1);
		prices.forEach(price => {
			expect(price).toBeGreaterThanOrEqual(minPrice);
			expect(price).toBeLessThanOrEqual(maxPrice);
		});
	});

	it('shows prices below zero on the logarithmic axis', () => {
		const minPrice = -8;
		const maxPrice = 4;

		const prices = generateVisibleLogarithmicPrices(minPrice, maxPrice);

		expect(prices.length).toBeGreaterThan(1);
		expect(Math.min(...prices)).toBeLessThan(0);
		expect(Math.max(...prices)).toBeGreaterThan(0);
		prices.forEach(price => {
			expect(price).toBeGreaterThanOrEqual(minPrice);
			expect(price).toBeLessThanOrEqual(maxPrice);
		});
	});

	it('does not show a minus sign for prices rounded to zero on the logarithmic axis', () => {
		const viewport = new TestViewportModel();
		// all prices of this range are rounded to zero by the formatter
		viewport.yStart = calcSymlogValue(-0.4);
		viewport.yEnd = calcSymlogValue(0.3);
		const generator = new NumericYAxisLabelsGenerator(
			null,
			() => undefined,
			viewport,
			value => value.toFixed(0),
			() => 'logarithmic',
			undefined,
			getDefaultConfig().components.yAxis,
		);

		const labels = generator.generateNumericLabels();
		const labelsBelowZero = labels.filter(label => label.value < 0);

		expect(labelsBelowZero.length).toBeGreaterThan(0);
		labelsBelowZero.forEach(label => expect(label.text).toBe('0'));
	});

	it('generates labels on a heavily squeezed logarithmic axis', () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const viewport = new TestViewportModel();
		// prices here are so big that a price increment is lost in floating point precision
		viewport.yStart = -80;
		viewport.yEnd = 80;
		const generator = new NumericYAxisLabelsGenerator(
			null,
			() => undefined,
			viewport,
			value => value.toFixed(2),
			() => 'logarithmic',
			undefined,
			getDefaultConfig().components.yAxis,
		);

		const labels = generator.generateNumericLabels();

		expect(errorSpy).not.toHaveBeenCalled();
		expect(labels.length).toBeGreaterThan(1);
		errorSpy.mockRestore();
	});

	it('generates labels when prices of the logarithmic axis exceed the number range', () => {
		const viewport = new TestViewportModel();
		viewport.yStart = -5000;
		viewport.yEnd = 5000;
		const generator = new NumericYAxisLabelsGenerator(
			null,
			() => undefined,
			viewport,
			value => value.toFixed(2),
			() => 'logarithmic',
			undefined,
			getDefaultConfig().components.yAxis,
		);

		const labels = generator.generateNumericLabels();

		expect(labels.length).toBeGreaterThan(1);
	});
});
