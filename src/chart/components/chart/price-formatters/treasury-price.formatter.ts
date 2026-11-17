/*
 * Copyright (C) 2019 - 2025 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { MathUtils } from '../../../utils/math.utils';
import { YAxisConfigTreasuryFormat, YAxisPriceFormat } from '../../../chart.config';

/**
 * Formats price values for US Treasury contracts in 32nds format
 *
 * Examples:
 *
 * 132.015625 => 132'00 (0.015625 = 0.5/32)
 * 132.0625 => 132'02 (0.0625 = 2/32)
 *
 */

export const TREASURY_32ND = 1 / 32; // 0.03125
export const GRAIN_EIGHTH = 1 / 8; // 0.125

/**
 * Resolves the active fractional price format from the y-axis config.
 * Returns undefined when prices should be decimal.
 */
export const resolvePriceFormat = (config?: YAxisConfigTreasuryFormat): YAxisPriceFormat | undefined => {
	if (config === undefined || !config.enabled) {
		return undefined;
	}
	return config.format ?? 'treasury';
};

export const fractionalPriceIncrement = (format?: YAxisPriceFormat): number | undefined => {
	if (format === 'treasury') {
		return TREASURY_32ND;
	}
	if (format === 'grain') {
		return GRAIN_EIGHTH;
	}
	return undefined;
};

const GRAIN_DENOMINATOR = 8;
const TREASURY_DENOMINATOR = 32;
// 1/32 = 0.03125 takes 5 decimal places, each further halving of the tick (1/64, 1/128...) adds one more
const TREASURY_32ND_DECIMALS = 5;
const DECIMAL_BASE = 10;
const MINUS = '-';
const TRAILING_FRACTION_ZEROS = /\.?0+$/;

interface FractionalPriceParts {
	negative: boolean;
	integer: number;
	// remainder of the price in units, always less than unitsInOne
	units: number;
}

/**
 * Splits a price into the integer part and the remainder in units (unitsInOne units make 1).
 * Rounds to the nearest unit first, so the remainder carries into the integer part instead of overflowing,
 * and works with the absolute value, so negative prices are not shifted by a whole unit.
 */
const splitPriceToUnits = (value: number, unitsInOne: number): FractionalPriceParts => {
	const totalUnits = Math.round(Math.abs(value) * unitsInOne);
	return {
		negative: value < 0 && totalUnits !== 0,
		integer: Math.floor(totalUnits / unitsInOne),
		units: totalUnits % unitsInOne,
	};
};

/**
 * Formats a price in grain eighths.
 *
 * 132.5 => "132 4/8"
 * 132 => "132"
 * 132.97 => "133"
 * -0.25 => "-0 2/8"
 */
export const grainPriceFormatter = (value: number): string => {
	const { negative, integer, units } = splitPriceToUnits(value, GRAIN_DENOMINATOR);
	const sign = negative ? MINUS : '';
	if (units === 0) {
		return `${sign}${integer}`;
	}
	return `${sign}${integer} ${units}/${GRAIN_DENOMINATOR}`;
};

/**
 * Number of digits to show after the 32nds, derived from the instrument price precision
 * (the number of decimal places of its min tick).
 *
 * tick 1/32 (precision 5) => 0, e.g. 112'06
 * tick 1/64 (precision 6) => 1, e.g. 112'06.5
 * tick 1/128 (precision 7) => 2, e.g. 112'06.75
 * a tick coarser than 1/32 => 0
 * This is the maximum: trailing zeros are not shown, e.g. 112'06 and 112'06.5 for a 1/128 tick.
 */
export const treasuryFractionDigits = (pricePrecision: number = 0): number =>
	Math.max(0, Math.round(pricePrecision) - TREASURY_32ND_DECIMALS);

/**
 * Formats a price in 32nds.
 * @param value - price
 * @param thousandsSeparator - separator for the integer part
 * @param pricePrecision - instrument price precision, defines the digits after the 32nds, see treasuryFractionDigits
 */
export const treasuryPriceFormatter = (
	value: number,
	thousandsSeparator?: string,
	pricePrecision: number = 0,
): string => {
	const fractionDigits = treasuryFractionDigits(pricePrecision);
	const unitsIn32nd = Math.pow(DECIMAL_BASE, fractionDigits);
	const { negative, integer, units } = splitPriceToUnits(value, TREASURY_DENOMINATOR * unitsIn32nd);

	// Format the integer part with the thousands separator if provided
	const formattedInteger =
		thousandsSeparator !== undefined
			? MathUtils.formatIntegerWithSeparator(integer, thousandsSeparator)
			: integer.toString();

	// Format the 32nds part to always show 2 digits (00-31) before the dot
	const integerDigits = 2;
	const padStartValue = fractionDigits > 0 ? integerDigits + 1 + fractionDigits : integerDigits;
	const thirtySecondsPadded = (units / unitsIn32nd).toFixed(fractionDigits).padStart(padStartValue, '0');
	// drop trailing zeros of the fraction: 06.50 => 06.5, 06.00 => 06
	const thirtySecondsFormatted =
		fractionDigits > 0 ? thirtySecondsPadded.replace(TRAILING_FRACTION_ZEROS, '') : thirtySecondsPadded;

	return `${negative ? MINUS : ''}${formattedInteger}'${thirtySecondsFormatted}`;
};

/**
 * Formats a price in the given fractional format.
 * @param format - fractional price format
 * @param value - price
 * @param pricePrecision - instrument price precision, used by the treasury format only
 * @param thousandsSeparator - separator for the integer part, used by the treasury format only
 */
export const fractionalPriceFormatter = (
	format: YAxisPriceFormat,
	value: number,
	pricePrecision?: number,
	thousandsSeparator?: string,
): string =>
	format === 'grain' ? grainPriceFormatter(value) : treasuryPriceFormatter(value, thousandsSeparator, pricePrecision);

const grainPricePattern = new RegExp(`^(-?)(\\d+)(?: ([1-${GRAIN_DENOMINATOR - 1}])/${GRAIN_DENOMINATOR})?$`);
export const isGrainPriceFormat = (value: string): boolean => grainPricePattern.test(value);

/**
 * Parses grain price format back to decimal number
 *
 * Examples:
 * 462 => 462
 * 462 2/8 => 462.25
 * -0 4/8 => -0.5
 */
export const parseGrainPrice = (value: string): number => {
	const match = value.match(grainPricePattern);
	if (!match) {
		// Return Number(value) for non-grain formats (this will be NaN for invalid strings)
		return Number(value);
	}
	const [, sign, integerPart, eighths = '0'] = match;
	const absolute = parseInt(integerPart, 10) + parseInt(eighths, 10) * GRAIN_EIGHTH;
	return sign === MINUS ? -absolute : absolute;
};

const getTreasuryPriceMatch = (value: string): RegExpMatchArray | null =>
	value.match(/^(\-?)0*(\d+)'((\d{2})(\.\d+)?)$/);
export const isTreasuryPriceFormat = (value: string) => Boolean(getTreasuryPriceMatch(value));

/**
 * Parses treasury price format back to decimal number
 *
 * Examples:
 * 132'00 => 132.0
 * 132'02 => 132.0625
 * 132'10 => 132.3125
 * -0'16 => -0.5
 */
export const parseTreasuryPrice = (value: string): number => {
	const match = getTreasuryPriceMatch(value);
	if (match) {
		const integerPart = parseInt(match[2], 10);
		const thirtySeconds = Number(match[3]);

		// Convert 32nds to decimal
		const absolute = integerPart + thirtySeconds * TREASURY_32ND;

		return match[1] === MINUS ? -absolute : absolute;
	}

	// Return Number(value) for non-treasury formats (this will be NaN for invalid strings)
	return Number(value);
};
