import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { signupImpl, loginImpl, signoutImpl, transferCartImpl, retrieveCustomerImpl, updateCustomerImpl, addCustomerAddressImpl, deleteCustomerAddressImpl, updateCustomerAddressImpl, updateCustomerPasswordImpl, sendResetPasswordEmailImpl } from './customer.server';

const signoutServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }: { data?: unknown[] }) => signoutImpl(...((data ?? []) as Parameters<typeof signoutImpl>)));

export const signout = (...args: Parameters<typeof signoutImpl>) =>
  signoutServer({ data: args as unknown[] }) as ReturnType<typeof signoutImpl>;

const transferCartServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => transferCartImpl(...(data as Parameters<typeof transferCartImpl>)));

export const transferCart = (...args: Parameters<typeof transferCartImpl>) =>
  transferCartServer({ data: args as unknown[] }) as ReturnType<typeof transferCartImpl>;

const retrieveCustomerServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => retrieveCustomerImpl(...(data as Parameters<typeof retrieveCustomerImpl>)));

export const retrieveCustomer = (...args: Parameters<typeof retrieveCustomerImpl>) =>
  retrieveCustomerServer({ data: args as unknown[] }) as ReturnType<typeof retrieveCustomerImpl>;

const updateCustomerServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateCustomerImpl(...(data as Parameters<typeof updateCustomerImpl>)));

export const updateCustomer = (...args: Parameters<typeof updateCustomerImpl>) =>
  updateCustomerServer({ data: args as unknown[] }) as ReturnType<typeof updateCustomerImpl>;

const deleteCustomerAddressServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => deleteCustomerAddressImpl(...(data as Parameters<typeof deleteCustomerAddressImpl>)));

export const deleteCustomerAddress = (...args: Parameters<typeof deleteCustomerAddressImpl>) =>
  deleteCustomerAddressServer({ data: args as unknown[] }) as ReturnType<typeof deleteCustomerAddressImpl>;

const updateCustomerPasswordServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateCustomerPasswordImpl(...(data as Parameters<typeof updateCustomerPasswordImpl>)));

export const updateCustomerPassword = (...args: Parameters<typeof updateCustomerPasswordImpl>) =>
  updateCustomerPasswordServer({ data: args as unknown[] }) as ReturnType<typeof updateCustomerPasswordImpl>;

const sendResetPasswordEmailServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => sendResetPasswordEmailImpl(...(data as Parameters<typeof sendResetPasswordEmailImpl>)));

export const sendResetPasswordEmail = (...args: Parameters<typeof sendResetPasswordEmailImpl>) =>
  sendResetPasswordEmailServer({ data: args as unknown[] }) as ReturnType<typeof sendResetPasswordEmailImpl>;

const signupServer = createServerFn({ method: 'POST' })
  .handler(({ data }: { data: FormData }) => signupImpl(data));

export const signup = (formData: FormData) => signupServer({ data: formData });

const loginServer = createServerFn({ method: 'POST' })
  .handler(({ data }) => loginImpl(data as FormData));

export const login = (formData: FormData) => loginServer({ data: formData });

const addCustomerAddressServer = createServerFn({ method: 'POST' })
  .handler(({ data }) => addCustomerAddressImpl(data as FormData));

export const addCustomerAddress = (formData: FormData) => addCustomerAddressServer({ data: formData });

const updateCustomerAddressServer = createServerFn({ method: 'POST' })
  .handler(({ data }) => updateCustomerAddressImpl(data as FormData));

export const updateCustomerAddress = (formData: FormData) => updateCustomerAddressServer({ data: formData });

export const customerQueryKey = () => ['storefront', 'customer'] as const;

export const customerQueryOptions = () =>
  queryOptions({
    queryKey: customerQueryKey(),
    queryFn: () => retrieveCustomer(),
    staleTime: 30_000,
  });
