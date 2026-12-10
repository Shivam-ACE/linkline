ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

# Short links share the root path with the app's pages and files.
RESERVED_CODES = frozenset({
    "api", "auth", "config", "dashboard", "docs", "favicon", "health", "index",
    "links", "login", "register", "robots", "src",
})


def encode_id(n: int) -> str:
    if n == 0:
        return ALPHABET[0]

    chars = []
    while n > 0:
        remainder = n % 62
        chars.append(ALPHABET[remainder])
        n //= 62

    chars.reverse()
    return "".join(chars)


def short_code(n: int) -> str:
    code = encode_id(n)
    # encode_id never adds a leading zero, so a prefixed code cannot collide.
    return "0" + code if code in RESERVED_CODES else code
