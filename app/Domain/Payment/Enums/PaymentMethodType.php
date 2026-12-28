<?php

namespace App\Domain\Payment\Enums;

enum PaymentMethodType: string
{
    case Cash = 'cash';
    case Qris = 'qris';
    case Transfer = 'transfer';
    case Card = 'card';

    /** Paid from the guest's phone through the payment gateway (Midtrans). Never offered at the cashier. */
    case Online = 'online';

    /** A down payment already received (booking), used up against the bill. Never offered in the cashier's method list. */
    case Deposit = 'deposit';

    /** Methods where the bank or gateway keeps a percentage of every charge. */
    public function hasFee(): bool
    {
        return $this === self::Card || $this === self::Online;
    }
}
