import datetime

def fibonacci(n: int) -> list[int]:
    seq = [0, 1]
    for _ in range(max(0, n - 2)):
        seq.append(seq[-1] + seq[-2])
    return seq[:n]

print("Xin chào từ Python tại CodeDock!")
print("Thời gian:", datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
print("10 số Fibonacci đầu:", fibonacci(10))
