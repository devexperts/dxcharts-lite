/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { getDefaultConfig } from '../../../../chart.config';
import { PriceIncrementsUtils } from '../../../../utils/price-increments.utils';
import { createPercentFormatter, createRegularPriceFormatter } from '../price.formatter';

const WITH_THOUSANDS_SEPARATOR = { withThousandsSeparator: true };

const DEFAULT_PRICE_PRECISIONS = PriceIncrementsUtils.computePrecisions([0.01, 1, 0.1, 10, 0.01]);
const DEFAULT_INTL_FORMATTER = getDefaultConfig().intlFormatter;
const DEFAULT_Y_AXIS_CONFIG = getDefaultConfig().components.yAxis;

interface MockIntlFormatter {
	decimalSeparator?: string;
	thousandsSeparator?: string;
}

interface MockDataSeries {
	pricePrecisions: number[];
	getBaseline?: () => number;
}

interface MockExtentOptions {
	intlFormatter?: MockIntlFormatter;
	pricePrecisions?: number[];
	dataSeries?: Set<MockDataSeries>;
}

const createMockDataSeries = (baseline: number, pricePrecisions = DEFAULT_PRICE_PRECISIONS): MockDataSeries => ({
	pricePrecisions,
	getBaseline: () => baseline,
});

const createMockExtent = ({
	intlFormatter = DEFAULT_INTL_FORMATTER,
	pricePrecisions = DEFAULT_PRICE_PRECISIONS,
	dataSeries,
}: MockExtentOptions = {}) => ({
	dataSeries: dataSeries ?? new Set([{ pricePrecisions }]),
	paneComponent: {
		intlFormatter,
	},
});

const createRegularFormatter = (options?: MockExtentOptions, yAxisConfig = createRegularYAxisConfig()) => {
	// @ts-expect-error partial YExtentComponent mock for price formatter tests
	return createRegularPriceFormatter(createMockExtent(options), yAxisConfig);
};

const createPercentFormatterFromMock = (options?: MockExtentOptions) => {
	// @ts-expect-error partial YExtentComponent mock for price formatter tests
	return createPercentFormatter(createMockExtent(options));
};

const createTreasuryYAxisConfig = () => ({
	...DEFAULT_Y_AXIS_CONFIG,
	treasuryFormat: { enabled: true, format: 'treasury' },
});

const createGrainYAxisConfig = () => ({
	...DEFAULT_Y_AXIS_CONFIG,
	treasuryFormat: { enabled: true, format: 'grain' },
});

const createLegacyTreasuryYAxisConfig = () => ({
	...DEFAULT_Y_AXIS_CONFIG,
	treasuryFormat: { enabled: true },
});

const createRegularYAxisConfig = () => ({
	...DEFAULT_Y_AXIS_CONFIG,
	treasuryFormat: { enabled: false },
});

describe('createRegularPriceFormatter', () => {
	describe('input coercion', () => {
		it('should format numeric values', () => {
			const formatter = createRegularFormatter();

			expect(formatter(123.45)).toBe('123.45');
		});

		it('should return em dash for falsy non-string values', () => {
			const formatter = createRegularFormatter();

			expect(formatter(undefined)).toBe('—');
			expect(formatter(null)).toBe('—');
		});
	});

	describe('thousands and decimal separators', () => {
		it('should not apply thousandsSeparator by default for values of 1000 or more', () => {
			const formatter = createRegularFormatter();
			expect(formatter(1234.5)).toBe('1234.50');
			expect(formatter(1234567.89)).toBe('1234567.89');
			expect(formatter(1234567890.12)).toBe('1234567890.12');
		});

		it('should apply thousandsSeparator for values of 1000 or more when withThousandsSeparator is true', () => {
			const formatter = createRegularFormatter();
			expect(formatter(1234.5, WITH_THOUSANDS_SEPARATOR)).toBe('1,234.50');
			expect(formatter(1234567.89, WITH_THOUSANDS_SEPARATOR)).toBe('1,234,567.89');
			expect(formatter(1234567890.12, WITH_THOUSANDS_SEPARATOR)).toBe('1,234,567,890.12');
		});

		it('should use toFixed without thousands grouping for values below 1000', () => {
			const formatter = createRegularFormatter();

			expect(formatter(999.99, WITH_THOUSANDS_SEPARATOR)).toBe('999.99');
		});

		it('should support custom decimalSeparator and thousandsSeparator when formatWithIntlSeparators is true', () => {
			const atWithSpaceFormatter = createRegularFormatter({
				intlFormatter: { decimalSeparator: '@', thousandsSeparator: ' ' },
			});
			const enUSFormatter = createRegularFormatter({
				intlFormatter: { decimalSeparator: '.', thousandsSeparator: ',' },
			});
			expect(enUSFormatter(1234.5, WITH_THOUSANDS_SEPARATOR)).toBe('1,234.50');
			expect(enUSFormatter(1234567.89, WITH_THOUSANDS_SEPARATOR)).toBe('1,234,567.89');
			expect(enUSFormatter(1234567890.12, WITH_THOUSANDS_SEPARATOR)).toBe('1,234,567,890.12');
			expect(atWithSpaceFormatter(1234.5, WITH_THOUSANDS_SEPARATOR)).toBe('1 234@50');
		});
	});

	describe('grain formatting', () => {
		it('should format grain prices in eighths when grain format is enabled', () => {
			const formatter = createRegularFormatter(undefined, createGrainYAxisConfig());

			expect(formatter(132)).toBe('132');
			expect(formatter(132.5)).toBe('132 4/8');
			expect(formatter(132.125)).toBe('132 1/8');
		});
	});

	describe('treasury formatting', () => {
		it('should format treasury prices when treasury format is enabled', () => {
			const formatter = createRegularFormatter(undefined, createTreasuryYAxisConfig());

			expect(formatter(132.0625)).toBe("132'02");
		});

		it('should use treasury format when enabled without an explicit format', () => {
			const formatter = createRegularFormatter(undefined, createLegacyTreasuryYAxisConfig());

			expect(formatter(132.0625)).toBe("132'02");
		});

		it('should ignore the format when disabled', () => {
			const formatter = createRegularFormatter({ pricePrecisions: [4] });

			expect(formatter(132.0625)).toBe('132.0625');
		});

		it('should derive the treasury fraction digits from the instrument tick', () => {
			// precisions 5, 6 and 7 correspond to ticks 1/32, 1/64 and 1/128
			const formatter32 = createRegularFormatter({ pricePrecisions: [5] }, createTreasuryYAxisConfig());
			const formatter64 = createRegularFormatter({ pricePrecisions: [6] }, createTreasuryYAxisConfig());
			const formatter128 = createRegularFormatter({ pricePrecisions: [7] }, createTreasuryYAxisConfig());

			expect(formatter32(112.1875)).toBe("112'06");
			expect(formatter64(112.203125)).toBe("112'06.5");
			expect(formatter128(112.2109375)).toBe("112'06.75");
		});

		it('should not group treasury integer part below 1000 even with thousandsSeparator', () => {
			const formatter = createRegularFormatter(
				{ intlFormatter: { decimalSeparator: '.', thousandsSeparator: ',' } },
				createTreasuryYAxisConfig(),
			);
			expect(formatter(999.5, WITH_THOUSANDS_SEPARATOR)).toBe("999'16");
		});

		it('should support custom thousandsSeparator in treasury format when formatWithIntlSeparators is true', () => {
			const commaSeparatorFormatter = createRegularFormatter(
				{ intlFormatter: { thousandsSeparator: ',' } },
				createTreasuryYAxisConfig(),
			);
			const spaceSeparatorFormatter = createRegularFormatter(
				{ intlFormatter: { thousandsSeparator: ' ' } },
				createTreasuryYAxisConfig(),
			);

			expect(spaceSeparatorFormatter(1234567.5, WITH_THOUSANDS_SEPARATOR)).toBe("1 234 567'16");
			expect(commaSeparatorFormatter(1234567.5, WITH_THOUSANDS_SEPARATOR)).toBe("1,234,567'16");
		});
	});

	describe('data series availability', () => {
		it('should return stringified value when main data series is missing', () => {
			const formatter = createRegularFormatter({ dataSeries: new Set() });

			expect(formatter(1234.56)).toBe('1234.56');
		});
	});

	describe('optional edge cases — review whether to keep', () => {
		// Boundary: exactly 1000 triggers thousands formatting path when formatWithIntlSeparators is true.
		it('should apply thousandsSeparator at exactly 1000 when formatWithIntlSeparators is true', () => {
			const formatter = createRegularFormatter({
				intlFormatter: { decimalSeparator: '.', thousandsSeparator: ',' },
			});

			expect(formatter(1000, WITH_THOUSANDS_SEPARATOR)).toBe('1,000.00');
		});

		// Current implementation uses `checkedValue >= 1000`, not absolute value.
		it('should apply thousandsSeparator for negative values above 1000 threshold check', () => {
			const formatter = createRegularFormatter({
				intlFormatter: { decimalSeparator: '.', thousandsSeparator: ',' },
			});

			expect(formatter(-1500, WITH_THOUSANDS_SEPARATOR)).toBe('-1,500.00');
		});

		// Treasury formatting takes precedence over intl thousands/decimal separators.
		it('should prefer treasury formatting over thousandsSeparator config', () => {
			const formatter = createRegularFormatter(
				{ intlFormatter: { decimalSeparator: ',', thousandsSeparator: ' ' } },
				createTreasuryYAxisConfig(),
			);

			expect(formatter(132.0625)).toBe("132'02");
		});

		// Invalid numeric strings become NaN and are stringified by the fallback path.
		it('should stringify NaN when data series is missing and input is not numeric', () => {
			const formatter = createRegularFormatter({ dataSeries: new Set() });

			expect(formatter('not-a-number')).toBe('NaN');
		});
	});
});

describe('createPercentFormatter', () => {
	describe('basic formatting', () => {
		it('should return zero percent for zero value', () => {
			const formatter = createPercentFormatterFromMock({ dataSeries: new Set() });

			expect(formatter(0)).toBe('0.00%');
		});

		it('should format value without conversion when no series is available', () => {
			const formatter = createPercentFormatterFromMock({ dataSeries: new Set() });

			expect(formatter(5)).toBe('5.00%');
		});

		it('should convert value using main data series baseline', () => {
			const formatter = createPercentFormatterFromMock({
				dataSeries: new Set([createMockDataSeries(100)]),
			});

			expect(formatter(110)).toBe('10.00%');
		});

		it('should convert value using explicitly passed data series', () => {
			const formatter = createPercentFormatterFromMock({ dataSeries: new Set() });
			const series = createMockDataSeries(200);

			// @ts-expect-error partial DataSeriesModel mock for price formatter tests
			expect(formatter(250, series)).toBe('25.00%');
		});

		it('should normalize negative zero percent display', () => {
			const formatter = createPercentFormatterFromMock({ dataSeries: new Set() });

			expect(formatter(-0.0001)).toBe('0.00%');
		});
	});
});
