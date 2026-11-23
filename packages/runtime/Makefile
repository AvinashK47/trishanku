CXX = g++
CXXFLAGS = -std=c++20 -Wall -Wextra -O2 -pedantic
TARGET_DIR = bin
TARGET = $(TARGET_DIR)/trishanku
SRCS = src/main.cpp

.PHONY: all build run rootfs clean

all: build

rootfs:
	@./scripts/fetch-rootfs.sh

build: $(TARGET)

$(TARGET): $(SRCS)
	@mkdir -p $(TARGET_DIR)
	$(CXX) $(CXXFLAGS) $(SRCS) -o $(TARGET)
	@echo "✓ Built $(TARGET) successfully"

run: build
	@sudo $(TARGET)

clean:
	@rm -rf $(TARGET_DIR)
	@echo "✓ Cleaned build artifacts"
