/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { getDefaultConfig } from '../../chart.config';
import { TimeZoneModel } from '../../model/time-zone.model';
import { clampTimestamp, DATE_LIMIT_MS, isValidTimestamp, MAX_TIMESTAMP, MIN_TIMESTAMP } from '../timestamp.utils';

describe('timestamp.utils', () => {
	it('DATE_LIMIT_MS is the last timestamp a Date can hold', () => {
		expect(Number.isNaN(new Date(DATE_LIMIT_MS).getTime())).toBe(false);
		expect(Number.isNaN(new Date(DATE_LIMIT_MS + 1).getTime())).toBe(true);
	});

	describe('formatting in a timezone', () => {
		// the furthest timezones from UTC in both directions
		const formatIn = (timezone: string, timestamp: number) => {
			const config = getDefaultConfig();
			config.timezone = timezone;
			return new TimeZoneModel(config).getDateTimeFormatter('dd.MM.yyyy HH:mm')(timestamp);
		};

		it('the Date limit itself cannot be formatted east of UTC', () => {
			expect(() => formatIn('Pacific/Kiritimati', DATE_LIMIT_MS)).toThrow();
		});

		it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC'])(
			'MAX_TIMESTAMP and MIN_TIMESTAMP format in %s',
			tz => {
				expect(() => formatIn(tz, MAX_TIMESTAMP)).not.toThrow();
				expect(() => formatIn(tz, MIN_TIMESTAMP)).not.toThrow();
			},
		);
	});

	it.each([
		[1_700_000_000_000, true],
		[MAX_TIMESTAMP, true],
		[MIN_TIMESTAMP, true],
		[MAX_TIMESTAMP + 1, false],
		[DATE_LIMIT_MS, false],
		[2.6e20, false],
		[NaN, false],
		[Infinity, false],
		['1700000000000', false],
		[undefined, false],
	])('isValidTimestamp(%p) is %p', (value, expected) => {
		expect(isValidTimestamp(value)).toBe(expected);
	});

	it('clamps timestamps outside of the Date range', () => {
		expect(clampTimestamp(2.6e20)).toBe(MAX_TIMESTAMP);
		expect(clampTimestamp(-2.6e20)).toBe(MIN_TIMESTAMP);
		expect(clampTimestamp(Infinity)).toBe(MAX_TIMESTAMP);
		expect(clampTimestamp(1_000)).toBe(1_000);
	});

	it('replaces NaN with the fallback', () => {
		expect(clampTimestamp(NaN)).toBe(0);
		expect(clampTimestamp(NaN, 5_000)).toBe(5_000);
	});
});
