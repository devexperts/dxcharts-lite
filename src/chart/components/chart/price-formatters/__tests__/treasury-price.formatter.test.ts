/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import {
	treasuryPriceFormatter,
	grainPriceFormatter,
	parseTreasuryPrice,
	isTreasuryPriceFormat,
	isGrainPriceFormat,
	fractionalPriceFormatter,
	parseGrainPrice,
	treasuryFractionDigits,
	resolvePriceFormat,
	TREASURY_32ND,
	GRAIN_EIGHTH,
} from '../treasury-price.formatter';

describe('Treasury Price Formatter', () => {
	describe('treasuryPriceFormatter', () => {
		it('should format decimal prices to treasury format', () => {
			expect(treasuryPriceFormatter(132.0)).toBe("132'00");
			expect(treasuryPriceFormatter(132.0625)).toBe("132'02");
			expect(treasuryPriceFormatter(132.3125)).toBe("132'10");
			expect(treasuryPriceFormatter(132.5)).toBe("132'16");
			expect(treasuryPriceFormatter(132.96875)).toBe("132'31");
		});

		it('should handle edge cases', () => {
			expect(treasuryPriceFormatter(0)).toBe("0'00");
			expect(treasuryPriceFormatter(0.03125)).toBe("0'01");
			expect(treasuryPriceFormatter(1.0)).toBe("1'00");
		});

		it('should derive the 32nds fraction digits from the instrument tick', () => {
			// tick 1/32 = 0.03125 => precision 5
			expect(treasuryPriceFormatter(112.1875, undefined, 5)).toBe("112'06");
			// tick 1/64 = 0.015625 => precision 6
			expect(treasuryPriceFormatter(112.203125, undefined, 6)).toBe("112'06.5");
			expect(treasuryPriceFormatter(112.1875, undefined, 6)).toBe("112'06");
			// tick 1/128 = 0.0078125 => precision 7
			expect(treasuryPriceFormatter(112.2109375, undefined, 7)).toBe("112'06.75");
			// tick 1/256 = 0.00390625 => precision 8
			expect(treasuryPriceFormatter(132.00390625, undefined, 8)).toBe("132'00.125");
		});

		it('should not show trailing zeros after the 32nds', () => {
			// tick 1/128 => up to 2 digits
			expect(treasuryPriceFormatter(113.3125, undefined, 7)).toBe("113'10");
			expect(treasuryPriceFormatter(112.203125, undefined, 7)).toBe("112'06.5");
			// tick 1/256 => up to 3 digits
			expect(treasuryPriceFormatter(102.5546875, undefined, 8)).toBe("102'17.75");
			expect(treasuryPriceFormatter(132.001953125, undefined, 9)).toBe("132'00.0625");
			// zeros of whole 32nds are kept
			expect(treasuryPriceFormatter(112.3125, undefined, 6)).toBe("112'10");
			expect(treasuryPriceFormatter(112.625, undefined, 6)).toBe("112'20");
			expect(treasuryPriceFormatter(112, undefined, 6)).toBe("112'00");
		});

		it('should show whole 32nds when the tick is coarser than 1/32', () => {
			expect(treasuryPriceFormatter(344.15625, undefined, 2)).toBe("344'05");
			expect(treasuryPriceFormatter(344.15625, undefined, 0)).toBe("344'05");
		});

		it('should keep the thousands separator when precision is set', () => {
			expect(treasuryPriceFormatter(63032.15625, ',', 6)).toBe("63,032'05");
		});

		it('should not shift negative values by a whole unit', () => {
			expect(treasuryPriceFormatter(-0.5)).toBe("-0'16");
			expect(treasuryPriceFormatter(-132.0625)).toBe("-132'02");
			expect(treasuryPriceFormatter(-1234.5, ',')).toBe("-1,234'16");
			expect(treasuryPriceFormatter(-0.001)).toBe("0'00");
		});

		it('should carry into the integer part instead of showing 32/32', () => {
			expect(treasuryPriceFormatter(132.99)).toBe("133'00");
			expect(treasuryPriceFormatter(132.99, undefined, 6)).toBe("132'31.7");
			expect(treasuryPriceFormatter(132.999, undefined, 6)).toBe("133'00");
			expect(treasuryPriceFormatter(-132.99)).toBe("-133'00");
		});
	});

	describe('fractionalPriceFormatter', () => {
		it('should pick the formatter by the format', () => {
			expect(fractionalPriceFormatter('grain', 0.75)).toBe('0 6/8');
			expect(fractionalPriceFormatter('treasury', 0.75)).toBe("0'24");
			expect(fractionalPriceFormatter('treasury', 2.203125, 6)).toBe("2'06.5");
			expect(fractionalPriceFormatter('treasury', 1234.5, 5, ',')).toBe("1,234'16");
		});
	});

	describe('treasuryFractionDigits', () => {
		it('should count the digits a tick needs after the 32nds', () => {
			expect(treasuryFractionDigits(5)).toBe(0);
			expect(treasuryFractionDigits(6)).toBe(1);
			expect(treasuryFractionDigits(7)).toBe(2);
			expect(treasuryFractionDigits(2)).toBe(0);
			expect(treasuryFractionDigits()).toBe(0);
		});
	});

	describe('grainPriceFormatter', () => {
		it('should format prices in eighths', () => {
			expect(grainPriceFormatter(132)).toBe('132');
			expect(grainPriceFormatter(132.125)).toBe('132 1/8');
			expect(grainPriceFormatter(132.25)).toBe('132 2/8');
			expect(grainPriceFormatter(132.5)).toBe('132 4/8');
			expect(grainPriceFormatter(132.875)).toBe('132 7/8');
		});

		it('should not shift negative values by a whole unit', () => {
			expect(grainPriceFormatter(-0.13)).toBe('-0 1/8');
			expect(grainPriceFormatter(-0.41)).toBe('-0 3/8');
			expect(grainPriceFormatter(-132.5)).toBe('-132 4/8');
			expect(grainPriceFormatter(-0.01)).toBe('0');
		});

		it('should carry into the integer part instead of showing 8/8', () => {
			expect(grainPriceFormatter(132.97)).toBe('133');
			expect(grainPriceFormatter(0.99)).toBe('1');
			expect(grainPriceFormatter(-132.97)).toBe('-133');
		});
	});

	describe('parseGrainPrice', () => {
		it('should parse grain format back to decimal', () => {
			expect(parseGrainPrice('462')).toBe(462);
			expect(parseGrainPrice('462 2/8')).toBe(462.25);
			expect(parseGrainPrice('463 4/8')).toBe(463.5);
			expect(parseGrainPrice('-0 4/8')).toBe(-0.5);
		});

		it('should fall back to Number for other formats', () => {
			expect(parseGrainPrice('462.25')).toBe(462.25);
			expect(parseGrainPrice('462 8/8')).toBe(NaN);
			expect(parseGrainPrice('invalid')).toBe(NaN);
		});

		it('should round trip with the formatter', () => {
			expect(parseGrainPrice(grainPriceFormatter(462.75))).toBe(462.75);
			expect(parseGrainPrice(grainPriceFormatter(-462.75))).toBe(-462.75);
		});
	});

	describe('isGrainPriceFormat', () => {
		it('should identify grain quotes', () => {
			expect(isGrainPriceFormat('132')).toBe(true);
			expect(isGrainPriceFormat('132 4/8')).toBe(true);
			expect(isGrainPriceFormat("132'02")).toBe(false);
			expect(isGrainPriceFormat('132.5')).toBe(false);
			expect(isGrainPriceFormat('-132 4/8')).toBe(true);
			expect(isGrainPriceFormat('132 8/8')).toBe(false);
		});
	});

	describe('parseTreasuryPrice', () => {
		it('should parse treasury format back to decimal', () => {
			expect(parseTreasuryPrice("132'00")).toBe(132.0);
			expect(parseTreasuryPrice("132'02")).toBe(132.0625);
			expect(parseTreasuryPrice("132'10")).toBe(132.3125);
			expect(parseTreasuryPrice("-0'16")).toBe(-0.5);
			expect(parseTreasuryPrice("112'06.5")).toBe(112.203125);
			expect(parseTreasuryPrice("132'16")).toBe(132.5);
			expect(parseTreasuryPrice("132'31")).toBe(132.96875);
		});

		it('should handle edge cases', () => {
			expect(parseTreasuryPrice("0'00")).toBe(0);
			expect(parseTreasuryPrice("0'01")).toBe(0.03125);
			expect(parseTreasuryPrice("1'00")).toBe(1.0);
		});

		it('should parse a fractional 32nd', () => {
			expect(parseTreasuryPrice("132'00.5")).toBe(132.015625);
			expect(parseTreasuryPrice("132'00.50")).toBe(132.015625);
			expect(parseTreasuryPrice("132'00.25")).toBe(132.0078125);
			expect(parseTreasuryPrice("132'00.125")).toBe(132.00390625);
		});

		it('should return NaN for invalid formats', () => {
			expect(parseTreasuryPrice('invalid')).toBe(NaN);
			expect(parseTreasuryPrice("132'")).toBe(NaN);
			expect(parseTreasuryPrice("'10")).toBe(NaN);
			expect(parseTreasuryPrice("132'1")).toBe(NaN);
			expect(parseTreasuryPrice("132'100")).toBe(NaN);
			expect(parseTreasuryPrice('abc123')).toBe(NaN);
		});
	});

	describe('isTreasuryPriceFormat', () => {
		it('should identify valid treasury format strings', () => {
			expect(isTreasuryPriceFormat("132'00")).toBe(true);
			expect(isTreasuryPriceFormat("132'10")).toBe(true);
			expect(isTreasuryPriceFormat("0'00")).toBe(true);
			expect(isTreasuryPriceFormat("1'31")).toBe(true);
			expect(isTreasuryPriceFormat("132'00.50")).toBe(true);
			expect(isTreasuryPriceFormat("132'00.125")).toBe(true);
		});

		it('should reject invalid formats', () => {
			expect(isTreasuryPriceFormat('invalid')).toBe(false);
			expect(isTreasuryPriceFormat('132')).toBe(false);
			expect(isTreasuryPriceFormat("132'")).toBe(false);
			expect(isTreasuryPriceFormat("'10")).toBe(false);
			expect(isTreasuryPriceFormat("132'1")).toBe(false);
			expect(isTreasuryPriceFormat("132'100")).toBe(false);
		});
	});

	describe('resolvePriceFormat', () => {
		it('should return undefined when the config is missing or disabled', () => {
			expect(resolvePriceFormat(undefined)).toBeUndefined();
			expect(resolvePriceFormat({ enabled: false })).toBeUndefined();
			expect(resolvePriceFormat({ enabled: false, format: 'grain' })).toBeUndefined();
		});

		it('should default to treasury when enabled without a format', () => {
			expect(resolvePriceFormat({ enabled: true })).toBe('treasury');
		});

		it('should return the configured format when enabled', () => {
			expect(resolvePriceFormat({ enabled: true, format: 'treasury' })).toBe('treasury');
			expect(resolvePriceFormat({ enabled: true, format: 'grain' })).toBe('grain');
		});
	});

	describe('TREASURY_32ND constant', () => {
		it('should equal 1/32', () => {
			expect(TREASURY_32ND).toBe(1 / 32);
			expect(TREASURY_32ND).toBe(0.03125);
		});
	});

	describe('GRAIN_EIGHTH constant', () => {
		it('should equal 1/8', () => {
			expect(GRAIN_EIGHTH).toBe(1 / 8);
			expect(GRAIN_EIGHTH).toBe(0.125);
		});
	});

	describe('Round trip conversion', () => {
		it('should maintain precision through format and parse cycle', () => {
			const originalPrice = 234.3125;
			const formatted = treasuryPriceFormatter(originalPrice);
			const parsed = parseTreasuryPrice(formatted);
			expect(parsed).toBe(originalPrice);
		});

		it('should round-trip a fractional 32nd at the given precision', () => {
			const originalPrice = 132.015625;
			const formatted = treasuryPriceFormatter(originalPrice, undefined, 6);
			expect(parseTreasuryPrice(formatted)).toBe(originalPrice);
		});

		it('should work with various precision levels', () => {
			const testCases = [
				132.0, // 132'00
				132.03125, // 132'01
				132.0625, // 132'02
				132.09375, // 132'03
				132.125, // 132'04
				132.15625, // 132'05
				132.1875, // 132'06
				132.21875, // 132'07
				132.25, // 132'08
				132.28125, // 132'09
				132.3125, // 132'10
			];

			testCases.forEach(price => {
				const formatted = treasuryPriceFormatter(price);
				const parsed = parseTreasuryPrice(formatted);
				expect(parsed).toBe(price);
			});
		});
	});
});
