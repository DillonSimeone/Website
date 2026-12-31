struct Description {
    unsigned char app_elf_sha256[32];
};

inline const Description* esp_app_get_description() {
    static const Description description = {{0xbe, 0xef}};
    return &description;
}
