import { clearerSafe, constVoid, identity, nonNullableTypeGuard, notEmpty, Unsubscriber } from '../function.utils';

describe('function utils', () => {
	describe('clearerSafe', () => {
		it('should call every unsubscriber and empty the array', () => {
			const first = jest.fn();
			const second = jest.fn();
			const unsubscribers: Unsubscriber[] = [first, second];

			const clear = clearerSafe(unsubscribers);
			clear();

			expect(first).toHaveBeenCalledTimes(1);
			expect(second).toHaveBeenCalledTimes(1);
			expect(unsubscribers).toEqual([]);
		});

		it('should be safe to call twice', () => {
			const unsubscriber = jest.fn();
			const unsubscribers: Unsubscriber[] = [unsubscriber];
			const clear = clearerSafe(unsubscribers);

			clear();
			clear();

			expect(unsubscriber).toHaveBeenCalledTimes(1);
			expect(unsubscribers).toEqual([]);
		});
	});

	describe('identity', () => {
		it('should return the same value', () => {
			const value = { id: 1 };
			expect(identity(value)).toBe(value);
			expect(identity(42)).toBe(42);
			expect(identity(null)).toBe(null);
		});
	});

	describe('notEmpty', () => {
		it('should return false for null and undefined', () => {
			expect(notEmpty(null)).toBe(false);
			expect(notEmpty(undefined)).toBe(false);
		});

		it('should return true for other values', () => {
			expect(notEmpty(0)).toBe(true);
			expect(notEmpty('')).toBe(true);
			expect(notEmpty(false)).toBe(true);
			expect(notEmpty([])).toBe(true);
		});
	});

	describe('constVoid', () => {
		it('should return undefined', () => {
			expect(constVoid()).toBeUndefined();
		});
	});

	describe('nonNullableTypeGuard', () => {
		it('should return false for null and undefined', () => {
			expect(nonNullableTypeGuard(null)).toBe(false);
			expect(nonNullableTypeGuard(undefined)).toBe(false);
		});

		it('should return true for other values', () => {
			expect(nonNullableTypeGuard(0)).toBe(true);
			expect(nonNullableTypeGuard('')).toBe(true);
			expect(nonNullableTypeGuard(false)).toBe(true);
		});
	});
});
