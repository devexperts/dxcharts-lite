/*
 * Copyright (C) 2019 - 2026 Devexperts Solutions IE Limited
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
import { Timestamp } from '../model/scaling/viewport.model';

/**
 * The largest timestamp a JS `Date` can represent (±100 000 000 days from the epoch).
 * Anything beyond it becomes an Invalid Date, and formatting such a date throws a RangeError.
 */
export const DATE_LIMIT_MS: Timestamp = 8_640_000_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;
// formatters shift a timestamp by the chart timezone and the local offset before building a Date,
// together up to ±28 hours, so the usable range has to stay clear of the Date limit
const DATE_LIMIT_SAFETY_MARGIN_MS = 7 * DAY_MS;
/**
 * The largest timestamp the chart works with: the Date limit minus a margin for timezone shifts.
 */
export const MAX_TIMESTAMP: Timestamp = DATE_LIMIT_MS - DATE_LIMIT_SAFETY_MARGIN_MS;
export const MIN_TIMESTAMP: Timestamp = -MAX_TIMESTAMP;

/**
 * Checks that the value is a timestamp the chart can format in any timezone.
 * @param timestamp
 */
export const isValidTimestamp = (timestamp: unknown): timestamp is Timestamp =>
	typeof timestamp === 'number' &&
	Number.isFinite(timestamp) &&
	timestamp >= MIN_TIMESTAMP &&
	timestamp <= MAX_TIMESTAMP;

/**
 * Brings the timestamp into the range the chart can format in any timezone.
 * Values outside the range are clamped to its bounds, a non-numeric value (NaN) is replaced with the fallback.
 * @param timestamp
 * @param fallback - used when the timestamp is NaN
 */
export const clampTimestamp = (timestamp: Timestamp, fallback: Timestamp = 0): Timestamp => {
	if (Number.isNaN(timestamp)) {
		return fallback;
	}
	return Math.min(MAX_TIMESTAMP, Math.max(MIN_TIMESTAMP, timestamp));
};
